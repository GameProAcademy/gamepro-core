/**
 * Contas nas plataformas (decisão do dono, 20/12/2026).
 *  - Toda conta do GamePro ID ganha conta em cada plataforma já no cadastro: o GamePro ID manda um aviso
 *    assinado (JWT RS256 com a chave de assinatura do próprio GamePro ID) ao endereço de eventos do produto.
 *  - A pessoa pode inativar, reativar ou excluir a conta de cada plataforma no painel. Enquanto estiver
 *    inativa ou excluída, o GamePro ID não deixa entrar naquela plataforma.
 *  - Avisos ficam numa fila com novas tentativas; nenhum envia e-mail.
 */
import { enqueueEntitlementsEvent } from '../billing/entitlement-events.js';
import { randomUUID } from 'node:crypto';
import { importJWK, SignJWT, type JWK } from 'jose';
import type { Db } from '../db/db.js';

export type EventType =
  | 'account.provision'
  | 'account.update'
  | 'account.deactivate'
  | 'account.reactivate'
  | 'account.delete'
  | 'entitlements.update'
  /** Modo comercial global (Pagamento Global — Liga/Desliga); sem pessoa. */
  | 'commercial.mode';
export type PlatformStatus = 'provisioning' | 'active' | 'inactive' | 'deleting' | 'deleted';

/** Plataformas com conta: as que têm client OIDC ativo com endereço de eventos. */
export async function platformTargets(
  db: Db,
  appKey?: string,
): Promise<{ client_id: string; app_key: string; events_uri: string }[]> {
  return db.query(
    `select client_id, application_key as app_key, events_uri from oauth_clients
      where events_uri is not null and status = 'active'
        and ($1::text is null or application_key = $1)
      order by application_key, client_id`,
    [appKey ?? null],
  );
}

async function accountData(db: Db, userId: string): Promise<Record<string, unknown> | null> {
  const [u] = await db.query<{
    public_id: string;
    email: string;
    email_verified: boolean;
    display_name: string;
    game_nick: string | null;
    preferred_locale: string;
    country: string | null;
  }>(
    `select u.public_id, e.email, (e.verified_at is not null) as email_verified, p.display_name,
            p.game_nick, p.preferred_locale, p.country
       from users u join user_profiles p on p.user_id = u.id
       join user_emails e on e.user_id = u.id and e.is_primary
      where u.id = $1`,
    [userId],
  );
  if (!u) return null;
  return {
    gamepro_id: u.public_id,
    email: u.email,
    email_verified: u.email_verified,
    name: u.display_name,
    nickname: u.game_nick,
    locale: u.preferred_locale,
    country: u.country,
  };
}

/** Enfileira o aviso para cada plataforma (ou só uma) e marca o estado esperado da conta. */
export async function enqueueAccountEvent(
  db: Db,
  userId: string,
  type: EventType,
  appKey?: string,
): Promise<number> {
  // Direitos têm fila própria (billing/entitlement-events.ts), com a foto dos direitos.
  if (type === 'entitlements.update') return 0;
  let targets = await platformTargets(db, appKey);
  // Atualização de dados (nome, país, nick…): só onde a pessoa tem conta; não mexe no estado dela.
  if (type === 'account.update') {
    const have = await db.query<{ app_key: string }>(
      `select app_key from user_product_accounts
        where user_id = $1 and status in ('provisioning', 'active', 'inactive')`,
      [userId],
    );
    const keys = new Set(have.map((r) => r.app_key));
    targets = targets.filter((t) => keys.has(t.app_key));
  }
  if (!targets.length) return 0;
  const data =
    type === 'account.provision' || type === 'account.update' ? await accountData(db, userId) : {};
  if (!data) return 0;
  if (type === 'account.update') {
    for (const t of targets) {
      await db.query(
        `insert into product_events (client_id, app_key, user_id, type, data) values ($1, $2, $3, $4, $5)`,
        [t.client_id, t.app_key, userId, type, JSON.stringify(data)],
      );
    }
    return targets.length;
  }
  const next: PlatformStatus =
    type === 'account.provision' || type === 'account.reactivate'
      ? 'provisioning'
      : type === 'account.deactivate'
        ? 'inactive'
        : 'deleting';
  for (const t of targets) {
    await db.query(
      `insert into product_events (client_id, app_key, user_id, type, data) values ($1, $2, $3, $4, $5)`,
      [t.client_id, t.app_key, userId, type, JSON.stringify(data)],
    );
    await db.query(
      `insert into user_product_accounts (user_id, app_key, status) values ($1, $2, $3)
       on conflict (user_id, app_key) do update set status = excluded.status, status_changed_at = now()`,
      [userId, t.app_key, next],
    );
  }
  return targets.length;
}

export interface EventSigner {
  sign(clientId: string, claims: Record<string, unknown>): Promise<string>;
}

/** Assina com a chave RS256 do GamePro ID (a mesma publicada em /oauth/jwks). */
export async function jwksSigner(issuer: string, privateJwks: string): Promise<EventSigner> {
  const { keys } = JSON.parse(privateJwks) as { keys: (JWK & { kid?: string })[] };
  const jwk = keys.find((k) => k.kty === 'RSA' && (k.use ?? 'sig') === 'sig' && k.d);
  if (!jwk) throw new Error('sem chave RSA de assinatura');
  const key = await importJWK({ ...jwk, alg: 'RS256' }, 'RS256');
  return {
    sign: (clientId, claims) =>
      new SignJWT(claims)
        .setProtectedHeader({
          alg: 'RS256',
          typ: 'gamepro-event+jwt',
          ...(jwk.kid ? { kid: jwk.kid } : {}),
        })
        .setIssuer(issuer)
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('5m')
        .setJti(randomUUID())
        .sign(key),
  };
}

const BACKOFF_MIN = [1, 5, 15, 60, 180, 720];
const MAX_ATTEMPTS = 12;

/** Estado da conta depois da resposta; null = não muda (atualização de dados). */
const FINAL_STATUS: Record<EventType, (result: string) => PlatformStatus | null> = {
  'account.update': () => null,
  // Direitos: só atualiza a foto na plataforma; o estado da conta não muda.
  'entitlements.update': () => null,
  'commercial.mode': () => null,
  'account.provision': (r) =>
    r === 'created' || r === 'already_linked' ? 'active' : 'provisioning',
  'account.reactivate': (r) =>
    r === 'active' || r === 'created' || r === 'already_linked' ? 'active' : 'provisioning',
  'account.deactivate': () => 'inactive',
  // "blocked": a plataforma recusou excluir (ex.: dono de um time); nada mudou lá.
  'account.delete': (r) =>
    r === 'deleted' || r === 'not_found' ? 'deleted' : r === 'blocked' ? 'active' : 'deleting',
};

/** Entrega os avisos vencidos. Devolve quantos foram entregues. */
/**
 * Contas criadas pelo billing (checkout sem login, importação) não passam pelo cadastro público, que é
 * quem pede a conta nas plataformas. Aqui, quem tem direito vivo e ainda não tem conta numa plataforma
 * conectada recebe o pedido de conta. Idempotente: o pedido grava `user_product_accounts`.
 */
export async function provisionEntitledUsers(db: Db, limit = 100): Promise<number> {
  const rows = await db.query<{ user_id: string; app_key: string }>(
    `select distinct g.user_id, g.app_key
       from entitlement_grants g join users u on u.id = g.user_id and u.status = 'active'
      where g.status in ('active', 'grace')
        and not exists (select 1 from user_product_accounts a where a.user_id = g.user_id and a.app_key = g.app_key)
      limit $1`,
    [limit],
  );
  let n = 0;
  for (const r of rows)
    n += await enqueueAccountEvent(db, r.user_id, 'account.provision', r.app_key);
  return n;
}

/**
 * Produto grátis é de todos (decisão do dono, 31/12/2026: "todos os users do Insights também devem estar no
 * Lobby"). Toda conta ativa ganha conta em cada produto grátis, aberto e com endereço de avisos. Quem a própria
 * pessoa ou o admin tirou de lá já tem registro ou bloqueio e fica como está.
 */
export async function provisionFreeProducts(db: Db, limit = 100): Promise<number> {
  const rows = await db.query<{ user_id: string; app_key: string }>(
    `select u.id as user_id, a.app_key
       from users u cross join billing_applications a
      where u.status = 'active' and a.pricing = 'free' and a.launch_status = 'enabled' and a.default_access
        and exists (select 1 from oauth_clients c where c.application_key = a.app_key
                     and c.events_uri is not null and c.status = 'active')
        and not exists (select 1 from user_product_accounts p where p.user_id = u.id and p.app_key = a.app_key)
        and not exists (select 1 from user_app_access x where x.user_id = u.id and x.app_key = a.app_key and not x.allowed)
      order by u.created_at limit $1`,
    [limit],
  );
  let n = 0;
  for (const r of rows)
    n += await enqueueAccountEvent(db, r.user_id, 'account.provision', r.app_key);
  return n;
}

export async function deliverDueEvents(
  db: Db,
  signer: EventSigner,
  opts: { fetchImpl?: typeof fetch; limit?: number; userId?: string } = {},
): Promise<number> {
  const f = opts.fetchImpl ?? fetch;
  const due = await db.query<{
    id: string;
    client_id: string;
    app_key: string;
    user_id: string | null;
    type: EventType;
    data: Record<string, unknown>;
    attempts: number;
    events_uri: string | null;
  }>(
    `select e.id, e.client_id, e.app_key, e.user_id, e.type, e.data, e.attempts, c.events_uri
       from product_events e join oauth_clients c using (client_id)
      where e.status = 'pending' and e.next_attempt_at <= now()
        and ($2::uuid is null or e.user_id = $2)
      order by e.id limit $1`,
    [opts.limit ?? 50, opts.userId ?? null],
  );
  let delivered = 0;
  for (const ev of due) {
    // Aviso de plataforma (modo comercial global) não tem pessoa: vai com sub fixo do Core.
    const platformWide = ev.type === 'commercial.mode';
    if ((!ev.user_id && !platformWide) || !ev.events_uri) {
      await db.query(
        `update product_events set status = 'dead', last_error = 'sem destino' where id = $1`,
        [ev.id],
      );
      continue;
    }
    let result = '';
    let error: string | null = null;
    try {
      const token = await signer.sign(ev.client_id, {
        sub: ev.user_id ?? 'gamepro-core',
        event: { type: ev.type, data: ev.data },
      });
      const res = await f(ev.events_uri, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({ event_token: token }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`http_${res.status}`);
      const body = (await res.json().catch(() => ({}))) as { result?: unknown };
      result = typeof body.result === 'string' ? body.result.slice(0, 80) : 'ok';
    } catch (e) {
      error = (e instanceof Error ? e.message : 'erro').slice(0, 200);
    }
    if (error) {
      const attempts = ev.attempts + 1;
      const wait = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] ?? 720;
      await db.query(
        `update product_events set attempts = $2::int, last_error = $3,
                status = case when $2::int >= $4::int then 'dead' else 'pending' end,
                next_attempt_at = now() + make_interval(mins => $5::int)
          where id = $1`,
        [ev.id, attempts, error, MAX_ATTEMPTS, wait],
      );
      continue;
    }
    delivered++;
    await db.query(
      `update product_events set status = 'delivered', delivered_at = now(), attempts = attempts + 1,
              last_error = null where id = $1`,
      [ev.id],
    );
    if (!ev.user_id) continue;
    // Conta recém-criada na plataforma: manda a foto dos direitos de novo (a anterior pode ter chegado
    // antes da conta existir e ter sido respondida com not_found).
    if (ev.type === 'account.provision' && result !== 'blocked') {
      await enqueueEntitlementsEvent(db, ev.user_id, [ev.app_key]);
    }
    await db.query(
      `update user_product_accounts
          set status = coalesce($3, status), last_result = $4,
              status_changed_at = case when $3::text is null then status_changed_at else now() end
        where user_id = $1 and app_key = $2`,
      [ev.user_id, ev.app_key, FINAL_STATUS[ev.type](result), result],
    );
  }
  return delivered;
}

export interface PlatformAccount {
  app_key: string;
  name: string;
  status: PlatformStatus | null;
  last_result: string | null;
  status_changed_at: string | null;
  /** Endereço público da plataforma (origem do `initiate_login_uri` do client ativo), para o botão "Acessar". */
  launch_uri: string | null;
}

/** Plataformas (com client de eventos) e o estado da conta da pessoa em cada uma. */
export async function listPlatformAccounts(db: Db, userId: string): Promise<PlatformAccount[]> {
  return db.query<PlatformAccount>(
    `select a.app_key, a.name, pa.status, pa.last_result, pa.status_changed_at,
            (select c.initiate_login_uri from oauth_clients c
              where c.application_key = a.app_key and c.status = 'active' and c.initiate_login_uri is not null
              order by c.client_id limit 1) as launch_uri
       from billing_applications a
       left join user_product_accounts pa on pa.app_key = a.app_key and pa.user_id = $1
      where exists (select 1 from oauth_clients c where c.application_key = a.app_key
                     and c.events_uri is not null and c.status = 'active')
      order by a.sort_order, a.app_key`,
    [userId],
  );
}

/** Conta da pessoa inativada ou excluída por ela nesta plataforma: o GamePro ID não deixa entrar. */
export async function platformBlocked(db: Db, userId: string, appKey: string): Promise<boolean> {
  const [row] = await db.query<{ status: PlatformStatus }>(
    `select status from user_product_accounts where user_id = $1 and app_key = $2`,
    [userId, appKey],
  );
  return row ? ['inactive', 'deleting', 'deleted'].includes(row.status) : false;
}

/**
 * Exclusões em andamento: a plataforma só responde "deleted" quando o trabalho dela termina. Uma vez
 * por hora pergunta de novo (o aviso de excluir é idempotente lá).
 */
export async function recheckDeleting(db: Db): Promise<number> {
  const rows = await db.query<{ user_id: string; app_key: string }>(
    `select pa.user_id, pa.app_key from user_product_accounts pa
      where pa.status = 'deleting' and pa.status_changed_at < now() - interval '1 hour'
        and not exists (select 1 from product_events e where e.user_id = pa.user_id
                         and e.app_key = pa.app_key and e.status = 'pending')
      limit 50`,
  );
  for (const r of rows) await enqueueAccountEvent(db, r.user_id, 'account.delete', r.app_key);
  return rows.length;
}
