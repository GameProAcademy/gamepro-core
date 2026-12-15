import { createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';
import type { MfaPurpose } from '../mail/templates.js';

export const MFA_CODE_TTL_MINUTES = 10;
export const MFA_MAX_ATTEMPTS = 5;
export const MFA_HOURLY_LIMIT = 5;

/** Chave HMAC dos códigos, derivada (HKDF) da chave de cifra do ambiente — nunca fica no banco. */
export function deriveMfaKey(base64Key: string): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(base64Key, 'base64'),
      Buffer.alloc(0),
      'gamepro-id/mfa-email-code/v1',
      32,
    ),
  );
}

function hmac(key: Buffer, challengeId: string, code: string): string {
  // O id do desafio entra no HMAC: o mesmo código em desafios diferentes gera valores diferentes.
  return createHmac('sha256', key).update(`${challengeId}:${code}`).digest('base64url');
}

/**
 * Cria um desafio e devolve o código em claro (vai só para o e-mail). Desafios anteriores abertos da
 * mesma finalidade são encerrados. `null` quando o limite por hora foi atingido.
 */
export async function createMfaChallenge(
  db: Db,
  key: Buffer,
  userId: string,
  purpose: MfaPurpose,
  interactionUid: string | null,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const recent = await one<{ n: number }>(
      tx,
      `select count(*)::int as n from mfa_challenges where user_id = $1 and created_at > now() - interval '1 hour'`,
      [userId],
    );
    if ((recent?.n ?? 0) >= MFA_HOURLY_LIMIT) return null;
    await tx.query(
      `update mfa_challenges set consumed_at = now()
        where user_id = $1 and purpose = $2 and consumed_at is null`,
      [userId, purpose],
    );
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const row = await one<{ id: string }>(
      tx,
      `insert into mfa_challenges (user_id, purpose, code_hmac, interaction_uid, expires_at)
       values ($1, $2, repeat('A', 43), $3, now() + make_interval(mins => $4::int)) returning id`,
      [userId, purpose, interactionUid, MFA_CODE_TTL_MINUTES],
    );
    if (!row) throw new Error('mfa challenge');
    await tx.query('update mfa_challenges set code_hmac = $2 where id = $1', [
      row.id,
      hmac(key, row.id, code),
    ]);
    return code;
  });
}

export type MfaVerifyResult = 'ok' | 'invalid' | 'locked';

/** Verifica o código; cada erro conta uma tentativa; no 5º erro o desafio trava. Uso único. */
export async function verifyMfaChallenge(
  db: Db,
  key: Buffer,
  where: { userId: string; purpose: MfaPurpose; interactionUid?: string | null },
  code: string,
): Promise<MfaVerifyResult> {
  return db.transaction(async (tx) => {
    const ch = await one<{ id: string; code_hmac: string; attempts: number }>(
      tx,
      `select id, code_hmac, attempts from mfa_challenges
        where user_id = $1 and purpose = $2 and consumed_at is null and expires_at > now()
          and interaction_uid is not distinct from $3
        order by created_at desc limit 1 for update`,
      [where.userId, where.purpose, where.interactionUid ?? null],
    );
    if (!ch || ch.attempts >= MFA_MAX_ATTEMPTS) return 'locked';
    const normalized = code.replace(/\s+/g, '');
    const expected = Buffer.from(ch.code_hmac);
    const actual = Buffer.from(
      /^\d{6}$/.test(normalized) ? hmac(key, ch.id, normalized) : 'x'.repeat(43),
    );
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      await tx.query('update mfa_challenges set consumed_at = now() where id = $1', [ch.id]);
      return 'ok';
    }
    const attempts = ch.attempts + 1;
    await tx.query(
      `update mfa_challenges set attempts = $2::int,
              consumed_at = case when $2::int >= $3::int then now() else null end
        where id = $1`,
      [ch.id, attempts, MFA_MAX_ATTEMPTS],
    );
    return attempts >= MFA_MAX_ATTEMPTS ? 'locked' : 'invalid';
  });
}

/**
 * Usuário que passou pela senha nesta interação (há um desafio de login criado para ela nos últimos
 * 30 min, consumido ou não — assim a tela continua após um bloqueio para permitir pedir novo código).
 */
export async function signInUserForInteraction(
  db: Db,
  interactionUid: string,
): Promise<string | null> {
  const row = await one<{ user_id: string }>(
    db,
    `select user_id from mfa_challenges
      where interaction_uid = $1 and purpose = 'sign_in' and created_at > now() - interval '30 minutes'
      order by created_at desc limit 1`,
    [interactionUid],
  );
  return row?.user_id ?? null;
}
