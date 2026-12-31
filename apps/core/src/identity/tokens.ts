import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';

export type TokenPurpose =
  'email_verify' | 'password_reset' | 'login_link' | 'billing_claim' | 'welcome_login';

export const TOKEN_TTL_SECONDS: Record<TokenPurpose, number> = {
  email_verify: 24 * 60 * 60,
  password_reset: 30 * 60,
  login_link: 15 * 60,
  billing_claim: 7 * 24 * 60 * 60,
  // Link de acesso do e-mail de boas-vindas após a compra: uso único, 24 h.
  welcome_login: 24 * 60 * 60,
};

/** Validade do link de criação de senha enviado à conta criada após uma compra (72 h). */
export const ACCOUNT_SETUP_TTL_SECONDS = 72 * 60 * 60;

/** Máximo de tokens emitidos por usuário e finalidade por hora (proteção contra abuso). */
export const TOKEN_HOURLY_LIMIT = 3;

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('base64url');
}

/**
 * Emite um token de uso único (256 bits) e devolve o valor em claro, que só existe no link enviado.
 * Tokens anteriores ativos da mesma finalidade são invalidados. Devolve `null` se o limite por hora foi
 * atingido (o chamador responde igual, sem revelar nada).
 */
export async function issueToken(
  db: Db,
  userId: string,
  purpose: TokenPurpose,
  ip?: string | null,
  context?: string,
  ttlSeconds?: number,
  /** Mantém os links já enviados da mesma finalidade (boas-vindas do Passe e do Lobby convivem). */
  keepOthers = false,
): Promise<string | null> {
  const raw = randomBytes(32).toString('base64url');
  return db.transaction(async (tx) => {
    const recent = await one<{ n: number }>(
      tx,
      `select count(*)::int as n from one_time_tokens
        where user_id = $1 and purpose = $2 and created_at > now() - interval '1 hour'`,
      [userId, purpose],
    );
    if ((recent?.n ?? 0) >= TOKEN_HOURLY_LIMIT) return null;
    if (!keepOthers)
      await tx.query(
        `update one_time_tokens set consumed_at = now()
        where user_id = $1 and purpose = $2 and consumed_at is null`,
        [userId, purpose],
      );
    await tx.query(
      `insert into one_time_tokens (user_id, purpose, token_hash, expires_at, requested_ip, context)
       values ($1, $2, $3, now() + make_interval(secs => $4::int), $5, $6)`,
      [
        userId,
        purpose,
        hashToken(raw),
        ttlSeconds ?? TOKEN_TTL_SECONDS[purpose],
        ip ?? null,
        context ?? null,
      ],
    );
    return raw;
  });
}

function wellFormed(raw: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(raw);
}

/** Consome atomicamente: só um pedido concorrente vence; expirados e já usados falham. */
export async function consumeToken(
  db: Db,
  raw: string,
  purpose: TokenPurpose,
  context?: string,
): Promise<string | null> {
  if (!wellFormed(raw)) return null;
  const row = await one<{ user_id: string }>(
    db,
    `update one_time_tokens set consumed_at = now()
      where token_hash = $1 and purpose = $2 and consumed_at is null and expires_at > now()
        and context is not distinct from $3
      returning user_id`,
    [hashToken(raw), purpose, context ?? null],
  );
  return row?.user_id ?? null;
}

/** Verifica sem consumir (para decidir se mostra o formulário). */
export async function tokenIsUsable(db: Db, raw: string, purpose: TokenPurpose): Promise<boolean> {
  if (!wellFormed(raw)) return false;
  const row = await one(
    db,
    `select 1 from one_time_tokens
      where token_hash = $1 and purpose = $2 and consumed_at is null and expires_at > now()`,
    [hashToken(raw), purpose],
  );
  return Boolean(row);
}

/** Lê um token utilizável sem consumi-lo (para validar o contexto antes de gastar o link). */
export async function peekToken(
  db: Db,
  raw: string,
  purpose: TokenPurpose,
): Promise<{ userId: string; context: string | null } | null> {
  if (!wellFormed(raw)) return null;
  const row = await one<{ user_id: string; context: string | null }>(
    db,
    `select user_id, context from one_time_tokens
      where token_hash = $1 and purpose = $2 and consumed_at is null and expires_at > now()`,
    [hashToken(raw), purpose],
  );
  return row ? { userId: row.user_id, context: row.context } : null;
}
