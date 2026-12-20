import { z } from 'zod';
import type { LegacyVerifier } from './legacy-auth.js';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';
import {
  burnPasswordCheck,
  hashPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
  verifyPassword,
} from './passwords.js';

export const LOCALES = ['pt-BR', 'en', 'es', 'fr', 'pt-PT'] as const;
export type Locale = (typeof LOCALES)[number];

export interface UserRecord {
  id: string;
  /** Identificador GamePro público (6 caracteres [A-Za-z0-9]). */
  public_id: string;
  status: 'active' | 'locked' | 'suspended' | 'deleted';
  email: string;
  email_verified: boolean;
  display_name: string;
  /** Nick no jogo (opcional para contas antigas). */
  game_nick: string | null;
  preferred_locale: Locale;
  mfa_email_enabled: boolean;
  created_at: string;
  /** País (ISO 3166-1 alfa-2) ou null. */
  country: string | null;
}

/** Nick no jogo: 2 a 32 caracteres, sem caracteres de controle. */
export const GAME_NICK = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .refine((v) => !/[\p{Cc}]/u.test(v));

export const registrationSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
  displayName: z.string().trim().min(1).max(80),
  gameNick: GAME_NICK,
  locale: z.enum(LOCALES),
  country: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
  ),
});
export type Registration = z.infer<typeof registrationSchema>;

/**
 * Versões dos textos aceitos no cadastro — as mesmas do CS2 INSIGHTS (gamepro.network/terms), que valem
 * para todo o ecossistema (Academy e GamePro ID incluídos).
 */
export const TERMS_VERSION = 'terms-2026-12-19';
export const MARKETING_CONSENT_VERSION = 'marketing-v2-2026-12-10';
export interface RegistrationConsents {
  terms: true;
  marketing: boolean;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const SELECT_USER = `
  select u.id, u.public_id, u.status, e.email, (e.verified_at is not null) as email_verified,
         p.display_name, p.game_nick, p.preferred_locale, u.mfa_email_enabled, u.created_at, p.country
    from users u
    join user_emails e on e.user_id = u.id and e.is_primary
    join user_profiles p on p.user_id = u.id`;

export async function findUserByEmail(db: Db, email: string): Promise<UserRecord | undefined> {
  return one<UserRecord>(db, `${SELECT_USER} where e.email_normalized = $1`, [
    normalizeEmail(email),
  ]);
}

/** p***r@example.com — para mostrar onde o código foi enviado sem expor o endereço inteiro. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const head = local.slice(0, 1);
  const tail = local.length > 2 ? local.slice(-1) : '';
  return `${head}***${tail}@${domain}`;
}

export async function findUserByPublicId(
  db: Db,
  publicId: string,
): Promise<UserRecord | undefined> {
  if (!/^[A-Za-z0-9]{6}$/.test(publicId)) return undefined;
  return one<UserRecord>(db, `${SELECT_USER} where u.public_id = $1`, [publicId]);
}

export async function findUserById(db: Db, id: string): Promise<UserRecord | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return one<UserRecord>(db, `${SELECT_USER} where u.id = $1`, [id]);
}

export type RegisterResult = { ok: true; userId: string } | { ok: false; reason: 'unavailable' };

export async function registerUser(
  db: Db,
  input: Registration,
  consents?: RegistrationConsents,
): Promise<RegisterResult> {
  const email = input.email.trim();
  const normalized = normalizeEmail(email);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const existing = await one(tx, 'select 1 from user_emails where email_normalized = $1', [
      normalized,
    ]);
    if (existing) return { ok: false, reason: 'unavailable' } as const;
    const user = await one<{ id: string }>(tx, 'insert into users default values returning id');
    if (!user) throw new Error('Falha ao criar usuário');
    await tx.query(
      'insert into user_profiles (user_id, display_name, game_nick, preferred_locale, country) values ($1, $2, $3, $4, $5)',
      [user.id, input.displayName, input.gameNick, input.locale, input.country ?? null],
    );
    await tx.query(
      `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, $2, $3, true)`,
      [user.id, email, normalized],
    );
    await tx.query('insert into credentials (user_id, password_hash) values ($1, $2)', [
      user.id,
      passwordHash,
    ]);
    if (consents) {
      await tx.query(
        `insert into user_consents (user_id, kind, version, granted) values
           ($1, 'terms', $2, true), ($1, 'marketing', $3, $4)`,
        [user.id, TERMS_VERSION, MARKETING_CONSENT_VERSION, consents.marketing],
      );
    }
    return { ok: true, userId: user.id } as const;
  });
}

/**
 * Conta criada com FACEIT (e-mail confirmado pela FACEIT, Termos aceitos na tela curta): sem senha — a
 * pessoa entra pela FACEIT e pode criar uma senha depois em "Esqueci a senha". Nunca une contas: se o
 * e-mail já existe, não cria.
 */
export async function registerFaceitUser(
  db: Db,
  input: {
    email: string;
    displayName: string;
    gameNick: string;
    locale: Locale;
    country?: string | undefined;
    marketing: boolean;
  },
): Promise<RegisterResult> {
  const email = input.email.trim();
  const normalized = normalizeEmail(email);
  return db.transaction(async (tx) => {
    const existing = await one(tx, 'select 1 from user_emails where email_normalized = $1', [
      normalized,
    ]);
    if (existing) return { ok: false, reason: 'unavailable' } as const;
    const user = await one<{ id: string }>(tx, 'insert into users default values returning id');
    if (!user) throw new Error('Falha ao criar usuário');
    await tx.query(
      'insert into user_profiles (user_id, display_name, game_nick, preferred_locale, country) values ($1, $2, $3, $4, $5)',
      [user.id, input.displayName, input.gameNick, input.locale, input.country ?? null],
    );
    await tx.query(
      `insert into user_emails (user_id, email, email_normalized, is_primary, verified_at)
       values ($1, $2, $3, true, now())`,
      [user.id, email, normalized],
    );
    await tx.query(
      `insert into user_consents (user_id, kind, version, granted, source) values
         ($1, 'terms', $2, true, 'register'), ($1, 'marketing', $3, $4, 'register')`,
      [user.id, TERMS_VERSION, MARKETING_CONSENT_VERSION, input.marketing],
    );
    return { ok: true, userId: user.id } as const;
  });
}

export type AuthResult =
  | { ok: true; user: UserRecord }
  | { ok: false; reason: 'invalid_credentials' | 'account_unavailable' };

/** Resposta idêntica para e-mail inexistente e senha errada (anti-enumeração). */
export async function authenticate(
  db: Db,
  email: string,
  password: string,
  legacy?: LegacyVerifier,
): Promise<AuthResult> {
  const row = await one<
    UserRecord & {
      password_hash: string | null;
      legacy_source_user_id: string | null;
    }
  >(
    db,
    `${SELECT_USER.replace('select u.id', 'select c.password_hash, l.source_user_id as legacy_source_user_id, u.id')}
       left join credentials c on c.user_id = u.id
       left join legacy_credentials l on l.user_id = u.id and l.migrated_at is null
      where e.email_normalized = $1 and (c.user_id is not null or l.user_id is not null)`,
    [normalizeEmail(email)],
  );
  if (!row) {
    await burnPasswordCheck(password);
    return { ok: false, reason: 'invalid_credentials' };
  }
  if (row.password_hash) {
    if (!(await verifyPassword(row.password_hash, password))) {
      return { ok: false, reason: 'invalid_credentials' };
    }
  } else {
    // Conta importada (ADR-0012): prova de posse da senha no produto de origem, depois hash próprio.
    if (
      !row.legacy_source_user_id ||
      !legacy ||
      password.length > PASSWORD_MAX ||
      !(await legacy.verify(row.email, password, row.legacy_source_user_id))
    ) {
      await burnPasswordCheck(password);
      return { ok: false, reason: 'invalid_credentials' };
    }
    const passwordHash = await hashPassword(password);
    await db.transaction(async (tx) => {
      await tx.query(
        `insert into credentials (user_id, password_hash) values ($1, $2)
         on conflict (user_id) do nothing`,
        [row.id, passwordHash],
      );
      await tx.query(
        'update legacy_credentials set migrated_at = now() where user_id = $1 and migrated_at is null',
        [row.id],
      );
    });
  }
  if (row.status !== 'active') return { ok: false, reason: 'account_unavailable' };
  const { password_hash: _ignored, legacy_source_user_id: _legacy, ...user } = row;
  return { ok: true, user };
}

/**
 * Cria um GamePro ID sem senha (conta criada após uma compra confirmada). O e-mail fica não verificado
 * até o dono definir a senha pelo link enviado a ele. Devolve `null` se o e-mail já existe.
 */
export async function createPasswordlessUser(
  db: Db,
  input: { email: string; displayName: string; locale: Locale; country?: string },
): Promise<string | null> {
  const email = input.email.trim();
  const normalized = normalizeEmail(email);
  if (!z.email().max(254).safeParse(email).success) return null;
  const existing = await one(db, 'select 1 from user_emails where email_normalized = $1', [
    normalized,
  ]);
  if (existing) return null;
  const user = await one<{ id: string }>(db, 'insert into users default values returning id');
  if (!user) throw new Error('Falha ao criar usuário');
  await db.query(
    'insert into user_profiles (user_id, display_name, preferred_locale, country) values ($1, $2, $3, $4)',
    [
      user.id,
      input.displayName.trim().slice(0, 80) || 'GamePro',
      input.locale,
      input.country ?? null,
    ],
  );
  await db.query(
    `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, $2, $3, true)`,
    [user.id, email, normalized],
  );
  return user.id;
}
