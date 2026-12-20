/**
 * FACEIT ligado ao GamePro ID (decisão do dono, 19/12/2026): entrar com FACEIT no GamePro ID vale para
 * todas as plataformas. Regras:
 *  - a conta FACEIT é identificada pelo id dela (guid), provado por OAuth (código + PKCE S256);
 *  - nunca se une conta por e-mail: uma conta FACEIT ainda não ligada só é ligada depois que a pessoa
 *    entra (ou cria a conta) no GamePro ID no MESMO fluxo, ou pela página Segurança, já logada;
 *  - state e tíquete de uso único, guardados só como hash, válidos por 10 minutos.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/db.js';

export interface FaceitProfile {
  id: string;
  nickname: string | null;
  /** E-mail informado pela FACEIT; só vale para criar conta quando `emailVerified` é true. */
  email?: string | null;
  emailVerified?: boolean;
}

export interface FaceitClient {
  authorizeUrl(state: string, codeChallenge: string): string;
  /** Troca o código pelo access token (cliente confidencial + PKCE). */
  exchange(code: string, codeVerifier: string): Promise<string>;
  profile(accessToken: string): Promise<FaceitProfile>;
}

const AUTHORIZE_URL = 'https://accounts.faceit.com';
const TOKEN_URL = 'https://api.faceit.com/auth/v1/oauth/token';
const USERINFO_URL = 'https://api.faceit.com/auth/v1/resources/userinfo';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FACEIT_ID = /^[A-Za-z0-9-]{8,64}$/;
export const STATE_TTL_MINUTES = 10;

/** id da conta FACEIT no userinfo: guid → player_id → playerId → sub (só se for UUID). */
export function resolveFaceitId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const r = payload as Record<string, unknown>;
  for (const key of ['guid', 'player_id', 'playerId', 'sub']) {
    const v = r[key];
    if (typeof v !== 'string') continue;
    const s = v.trim();
    if (!FACEIT_ID.test(s)) continue;
    if (key === 'sub' && !UUID.test(s)) continue;
    return s;
  }
  return null;
}

export function faceitHttpClient(opts: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): FaceitClient {
  const f = opts.fetchImpl ?? fetch;
  return {
    authorizeUrl(state, codeChallenge) {
      const url = new URL(AUTHORIZE_URL);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', opts.clientId);
      url.searchParams.set('redirect_uri', opts.redirectUri);
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('scope', 'openid profile email');
      // Sem isto a página da FACEIT para em "You must specify redirect_popup" (fluxo de página inteira).
      url.searchParams.set('redirect_popup', 'true');
      return url.toString();
    },
    async exchange(code, codeVerifier) {
      const res = await f(TOKEN_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(`${opts.clientId}:${opts.clientSecret}`).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: opts.redirectUri,
          client_id: opts.clientId,
          code_verifier: codeVerifier,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`faceit_token_${res.status}`);
      const body = (await res.json()) as { access_token?: unknown; error?: unknown };
      if (body.error || typeof body.access_token !== 'string') throw new Error('faceit_token');
      return body.access_token;
    },
    async profile(accessToken) {
      const res = await f(USERINFO_URL, {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`faceit_userinfo_${res.status}`);
      const body = (await res.json()) as Record<string, unknown>;
      const id = resolveFaceitId(body);
      if (!id) throw new Error('faceit_no_id');
      const nick = body['nickname'] ?? body['preferred_username'];
      const rawEmail = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
      const email = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,63}$/.test(rawEmail) ? rawEmail : null;
      return {
        id,
        nickname: typeof nick === 'string' && nick.trim() ? nick.trim().slice(0, 64) : null,
        email,
        // Só confia no e-mail quando a FACEIT diz, com booleano, que ele foi confirmado.
        emailVerified: email !== null && body['email_verified'] === true,
      };
    },
  };
}

const sha = (v: string) => createHash('sha256').update(v).digest('base64url');
const random = () => randomBytes(32).toString('base64url');

export async function createFaceitState(
  db: Db,
  input: { purpose: 'login'; interactionUid: string } | { purpose: 'link'; userId: string },
): Promise<{ state: string; codeChallenge: string }> {
  const state = random();
  const verifier = random();
  await db.query(
    `insert into external_auth_states (provider, purpose, state_hash, code_verifier, interaction_uid, user_id, expires_at)
     values ('faceit', $1, $2, $3, $4, $5, now() + make_interval(mins => $6))`,
    [
      input.purpose,
      sha(state),
      verifier,
      input.purpose === 'login' ? input.interactionUid : null,
      input.purpose === 'link' ? input.userId : null,
      STATE_TTL_MINUTES,
    ],
  );
  return { state, codeChallenge: sha(verifier) };
}

export interface StateRow {
  id: string;
  purpose: 'login' | 'link';
  code_verifier: string;
  interaction_uid: string | null;
  user_id: string | null;
}

/** Consome o state (uso único, dentro do prazo). Devolve null se inválido, usado ou vencido. */
export async function consumeFaceitState(db: Db, state: string): Promise<StateRow | null> {
  const [row] = await db.query<StateRow>(
    `update external_auth_states set consumed_at = now()
      where state_hash = $1 and consumed_at is null and expires_at > now()
      returning id, purpose, code_verifier, interaction_uid, user_id`,
    [sha(state)],
  );
  return row ?? null;
}

/** Guarda a conta FACEIT provada e devolve o tíquete de uso único para a interação concluir. */
export async function resolveFaceitState(
  db: Db,
  stateId: string,
  profile: FaceitProfile,
): Promise<string> {
  const ticket = random();
  await db.query(
    `update external_auth_states set resolved_subject = $2, resolved_nickname = $3, ticket_hash = $4,
            code_verifier = '', resolved_email = $5, resolved_email_verified = $6
      where id = $1`,
    [
      stateId,
      profile.id,
      profile.nickname,
      sha(ticket),
      profile.email ?? null,
      profile.emailVerified === true,
    ],
  );
  return ticket;
}

/** Troca o tíquete pela conta FACEIT provada, só na mesma interação e dentro do prazo. */
export async function consumeFaceitTicket(
  db: Db,
  interactionUid: string,
  ticket: string,
): Promise<{ subject: string; nickname: string | null } | null> {
  const [row] = await db.query<{ resolved_subject: string; resolved_nickname: string | null }>(
    `update external_auth_states set ticket_hash = null
      where ticket_hash = $1 and interaction_uid = $2 and expires_at > now()
        and resolved_subject is not null
      returning resolved_subject, resolved_nickname`,
    [sha(ticket), interactionUid],
  );
  return row ? { subject: row.resolved_subject, nickname: row.resolved_nickname } : null;
}

export async function faceitAccountOf(db: Db, subject: string): Promise<string | null> {
  const [row] = await db.query<{ user_id: string }>(
    `update user_external_identities set last_used_at = now()
      where provider = 'faceit' and subject = $1 returning user_id`,
    [subject],
  );
  return row?.user_id ?? null;
}

export async function faceitLinkOf(
  db: Db,
  userId: string,
): Promise<{ subject: string; nickname: string | null } | null> {
  const [row] = await db.query<{ subject: string; nickname: string | null }>(
    `select subject, nickname from user_external_identities where provider = 'faceit' and user_id = $1`,
    [userId],
  );
  return row ?? null;
}

export type LinkResult = 'linked' | 'already' | 'taken' | 'other_linked';

export async function linkFaceit(
  db: Db,
  userId: string,
  subject: string,
  nickname: string | null,
): Promise<LinkResult> {
  return db.transaction(async (tx) => {
    const [owner] = await tx.query<{ user_id: string }>(
      `select user_id from user_external_identities where provider = 'faceit' and subject = $1`,
      [subject],
    );
    if (owner) return owner.user_id === userId ? 'already' : 'taken';
    const [mine] = await tx.query(
      `select 1 from user_external_identities where provider = 'faceit' and user_id = $1`,
      [userId],
    );
    if (mine) return 'other_linked';
    await tx.query(
      `insert into user_external_identities (user_id, provider, subject, nickname) values ($1, 'faceit', $2, $3)`,
      [userId, subject, nickname],
    );
    return 'linked';
  });
}

export async function unlinkFaceit(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query(
    `delete from user_external_identities where provider = 'faceit' and user_id = $1 returning id`,
    [userId],
  );
  return rows.length > 0;
}

/**
 * Depois de entrar ou criar a conta com e-mail e senha na MESMA interação em que a pessoa provou uma
 * conta FACEIT ainda não ligada: liga as duas. Nada é ligado fora desse fluxo nem por e-mail.
 */
export async function linkPendingFaceit(
  db: Db,
  interactionUid: string,
  userId: string,
): Promise<LinkResult | null> {
  const [row] = await db.query<{
    id: string;
    resolved_subject: string;
    resolved_nickname: string | null;
  }>(
    `update external_auth_states set linked_at = now()
      where interaction_uid = $1 and purpose = 'login' and resolved_subject is not null
        and linked_at is null and expires_at > now()
      returning id, resolved_subject, resolved_nickname`,
    [interactionUid],
  );
  if (!row) return null;
  return linkFaceit(db, userId, row.resolved_subject, row.resolved_nickname);
}

export interface PendingFaceit {
  subject: string;
  nickname: string | null;
  email: string | null;
  emailVerified: boolean;
}

/** Conta FACEIT provada nesta interação e ainda não ligada (para criar conta com ela). */
export async function pendingFaceit(db: Db, interactionUid: string): Promise<PendingFaceit | null> {
  const [row] = await db.query<{
    resolved_subject: string;
    resolved_nickname: string | null;
    resolved_email: string | null;
    resolved_email_verified: boolean;
  }>(
    `select resolved_subject, resolved_nickname, resolved_email, resolved_email_verified
       from external_auth_states
      where interaction_uid = $1 and purpose = 'login' and resolved_subject is not null
        and linked_at is null and expires_at > now()
      order by created_at desc limit 1`,
    [interactionUid],
  );
  return row
    ? {
        subject: row.resolved_subject,
        nickname: row.resolved_nickname,
        email: row.resolved_email,
        emailVerified: row.resolved_email_verified,
      }
    : null;
}
