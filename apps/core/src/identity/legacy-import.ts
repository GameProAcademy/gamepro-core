import { z } from 'zod';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';
import { audit } from '../lib/audit.js';
import { isCountry } from '../i18n/countries.js';
import { LOCALES, normalizeEmail } from './users.js';

/**
 * Importação idempotente de contas de um produto para o GamePro ID (ADR-0012). Sem senha e sem hash: a senha
 * migra no primeiro login por prova de posse (`legacy_credentials`). Nenhum e-mail é enviado.
 *
 * - e-mail novo → cria a identidade global (UUID e GamePro ID novos), e-mail verificado se a origem verificou;
 * - mesma conta de origem já importada → nada muda (reexecutar não duplica);
 * - e-mail já existente no Core → não une automaticamente: devolve `conflict` (decisão do dono, caso a caso).
 */
export const legacyAccountSchema = z.object({
  sourceUserId: z.uuid(),
  email: z.email().max(254),
  emailVerifiedAt: z.iso.datetime({ offset: true }).nullable(),
  displayName: z.string().trim().min(1).max(80),
  locale: z.enum(LOCALES).default('pt-BR'),
  country: z.string().length(2).nullable().optional(),
  createdAt: z.iso.datetime({ offset: true }).optional(),
});
export type LegacyAccount = z.input<typeof legacyAccountSchema>;

export type ImportOutcome =
  | { status: 'created'; userId: string; publicId: string }
  | { status: 'already_imported'; userId: string; publicId: string }
  | { status: 'conflict' };

export async function importLegacyAccount(
  db: Db,
  source: 'academy',
  input: LegacyAccount,
): Promise<ImportOutcome> {
  const a = legacyAccountSchema.parse(input);
  const normalized = normalizeEmail(a.email);
  const out = await db.transaction(async (tx): Promise<ImportOutcome> => {
    const done = await one<{ user_id: string; public_id: string }>(
      tx,
      `select l.user_id, u.public_id from legacy_credentials l join users u on u.id = l.user_id
        where l.source = $1 and l.source_user_id = $2`,
      [source, a.sourceUserId],
    );
    if (done) return { status: 'already_imported', userId: done.user_id, publicId: done.public_id };
    const taken = await one(tx, 'select 1 from user_emails where email_normalized = $1', [
      normalized,
    ]);
    if (taken) return { status: 'conflict' };
    const user = await one<{ id: string; public_id: string }>(
      tx,
      `insert into users (created_at) values (coalesce($1::timestamptz, now())) returning id, public_id`,
      [a.createdAt ?? null],
    );
    if (!user) throw new Error('Falha ao criar usuário');
    await tx.query(
      'insert into user_profiles (user_id, display_name, preferred_locale, country) values ($1, $2, $3, $4)',
      [user.id, a.displayName, a.locale, a.country && isCountry(a.country) ? a.country : null],
    );
    await tx.query(
      `insert into user_emails (user_id, email, email_normalized, is_primary, verified_at)
       values ($1, $2, $3, true, $4)`,
      [user.id, a.email.trim(), normalized, a.emailVerifiedAt],
    );
    await tx.query(
      'insert into legacy_credentials (user_id, source, source_user_id) values ($1, $2, $3)',
      [user.id, source, a.sourceUserId],
    );
    return { status: 'created', userId: user.id, publicId: user.public_id };
  });
  if (out.status === 'created') {
    await audit(db, {
      actorType: 'system',
      action: 'identity.legacy_import',
      targetType: 'user',
      targetId: out.userId,
      outcome: 'success',
      metadata: { source, source_user_id: a.sourceUserId },
    });
  }
  return out;
}
