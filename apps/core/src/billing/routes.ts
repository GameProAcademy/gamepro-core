import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { timingSafeEqual } from 'node:crypto';
import type { Db } from '../db/db.js';
import type { SecretBox } from '../lib/secret-box.js';
import { effectiveEntitlements } from './entitlements.js';
import { billingMetrics } from './metrics.js';
import { can, rolesOf } from './rbac.js';
import { stripeEventSchema, storeEvent } from './events.js';
import { verifyStripeSignature } from './signature.js';

export interface BillingRouteOptions {
  /** Segredos de assinatura do endpoint (rotação: vários). Vazio = webhook desligado (404). */
  webhookSecrets: string[];
  /** Modo Stripe que este ambiente aceita (staging: teste; produção: live). */
  livemode: boolean;
  now?: () => number;
  box: SecretBox;
}

/**
 * Autentica uma aplicação GamePro (client confidencial) por HTTP Basic. A aplicação só consulta direitos
 * do próprio app (`application_key` do client = `:appId`).
 */
async function appClient(db: Db, box: SecretBox, req: FastifyRequest): Promise<string | undefined> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Basic ')) return undefined;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx <= 0) return undefined;
  const clientId = decodeURIComponent(decoded.slice(0, idx));
  const secret = decodeURIComponent(decoded.slice(idx + 1));
  const [row] = await db.query<{ application_key: string; secret_ciphertext: string | null }>(
    `select application_key, secret_ciphertext from oauth_clients
      where client_id = $1 and client_type = 'confidential' and status = 'active'`,
    [clientId],
  );
  if (!row?.secret_ciphertext) return undefined;
  let expected: string;
  try {
    expected = box.open(row.secret_ciphertext);
  } catch {
    return undefined;
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b) ? row.application_key : undefined;
}

/** Usuário do access token OIDC (Bearer). Token inválido, expirado ou de conta inativa → undefined. */
export async function bearerUser(
  provider: Provider,
  db: Db,
  req: FastifyRequest,
): Promise<string | undefined> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return undefined;
  const value = header.slice(7).trim();
  if (!value || value.length > 2048) return undefined;
  const token = await provider.AccessToken.find(value);
  if (!token || token.isExpired || !token.accountId) return undefined;
  const [user] = await db.query<{ id: string }>(
    `select id from users where id = $1 and status = 'active'`,
    [token.accountId],
  );
  return user?.id;
}

function unauthorized(reply: FastifyReply) {
  return reply
    .code(401)
    .header('www-authenticate', 'Bearer error="invalid_token"')
    .header('cache-control', 'no-store')
    .send({ error: 'invalid_token' });
}

export function registerBillingRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  opts: BillingRouteOptions,
): void {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));

  // Webhook: escopo próprio com corpo BRUTO (a assinatura é sobre os bytes exatos recebidos).
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      '*',
      { parseAs: 'buffer', bodyLimit: 512 * 1024 },
      (_req, body, done) => done(null, body),
    );
    scope.post('/v1/stripe/webhook', async (req, reply) => {
      if (opts.webhookSecrets.length === 0) return reply.code(404).send({ error: 'not_found' });
      const raw = req.body;
      if (!Buffer.isBuffer(raw)) return reply.code(400).send({ error: 'bad_request' });
      const signature = req.headers['stripe-signature'];
      if (
        !verifyStripeSignature(
          raw,
          typeof signature === 'string' ? signature : undefined,
          opts.webhookSecrets,
          now(),
        )
      ) {
        req.log.warn('stripe webhook: assinatura inválida');
        return reply.code(400).send({ error: 'invalid_signature' });
      }
      let json: unknown;
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        return reply.code(400).send({ error: 'bad_request' });
      }
      const parsed = stripeEventSchema.safeParse(json);
      if (!parsed.success) return reply.code(400).send({ error: 'bad_request' });
      // Evento do modo errado (ex.: Live chegando no staging): recusado sem gravar.
      if (parsed.data.livemode !== opts.livemode) {
        return reply.code(400).send({ error: 'wrong_mode' });
      }
      const stored = await storeEvent(db, parsed.data);
      return reply.code(200).send({ received: true, duplicate: stored === 'duplicate' });
    });
  });

  app.get('/v1/me/entitlements', async (req, reply) => {
    const userId = await bearerUser(provider, db, req);
    if (!userId) return unauthorized(reply);
    const entitlements = await effectiveEntitlements(db, userId);
    const [u] = await db.query<{ public_id: string }>('select public_id from users where id = $1', [
      userId,
    ]);
    return reply
      .header('cache-control', 'no-store')
      .send({ user: userId, gamepro_id: u?.public_id, entitlements });
  });

  app.get(
    '/v1/apps/:appId/entitlements',
    { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const appId = (req.params as { appId: string }).appId;
      const appKey = await appClient(db, opts.box, req);
      if (!appKey) {
        return reply
          .code(401)
          .header('www-authenticate', 'Basic realm="gamepro-apps"')
          .send({ error: 'invalid_client' });
      }
      if (appKey !== appId) return reply.code(403).send({ error: 'forbidden' });
      // `user`: o `sub` (UUID) ou o Identificador GamePro de 6 caracteres.
      const raw = (req.query as { user?: unknown }).user;
      const byUuid = typeof raw === 'string' && /^[0-9a-f-]{36}$/i.test(raw);
      const byPublic = typeof raw === 'string' && /^[A-Za-z0-9]{6}$/.test(raw);
      if (!byUuid && !byPublic) return reply.code(400).send({ error: 'bad_request' });
      const [u] = await db.query<{ id: string; public_id: string }>(
        `select id, public_id from users where ${byUuid ? 'id = $1::uuid' : 'public_id = $1'}`,
        [raw],
      );
      const user = u?.id ?? (byUuid ? String(raw) : '');
      const entitlements = u ? await effectiveEntitlements(db, u.id, appId) : [];
      return reply.header('cache-control', 'no-store').send({
        user,
        gamepro_id: u?.public_id ?? null,
        app: appId,
        active: entitlements.length > 0,
        entitlements,
      });
    },
  );

  // Métricas para integrações internas: exige papel financeiro e MFA ligada na conta.
  app.get('/v1/admin/billing/metrics', async (req, reply) => {
    const userId = await bearerUser(provider, db, req);
    if (!userId) return unauthorized(reply);
    const [u] = await db.query<{ mfa: boolean }>(
      'select mfa_email_enabled as mfa from users where id = $1',
      [userId],
    );
    const roles = await rolesOf(db, userId);
    if (!u?.mfa || !can(roles, 'finance')) return reply.code(403).send({ error: 'forbidden' });
    return reply.header('cache-control', 'no-store').send(await billingMetrics(db, opts.livemode));
  });

  app.get('/v1/me/subscriptions', async (req, reply) => {
    const userId = await bearerUser(provider, db, req);
    if (!userId) return unauthorized(reply);
    const subscriptions = await db.query<Record<string, unknown>>(
      // plan_type e legacy_status: mesmos valores que as receitas do WordPress gravavam no usuário
      // (plan_type monthly/yearly; subscription_status active/overdue/canceled/deleted).
      `select s.stripe_subscription_id as id, s.financial_status, s.access_status, s.currency,
              s.current_period_end, s.cancel_at_period_end, s.grace_until,
              case max(i.recurring_interval) when 'year' then 'yearly' when 'month' then 'monthly' end as plan_type,
              case when s.access_status = 'grace' then 'overdue'
                   when s.access_status = 'active' and s.cancel_at_period_end then 'canceled'
                   when s.access_status = 'active' then 'active'
                   when s.access_status in ('suspended', 'ended') then 'deleted'
                   else 'pending' end as legacy_status,
              coalesce(array_agg(i.stripe_product_id) filter (where i.stripe_product_id is not null), '{}') as products
         from billing_subscriptions s
         join billing_customers c on c.id = s.customer_id and c.link_status = 'linked' and c.user_id = $1
         left join billing_subscription_items i on i.stripe_subscription_id = s.stripe_subscription_id
        group by s.stripe_subscription_id
        order by s.created_at desc`,
      [userId],
    );
    return reply.header('cache-control', 'no-store').send({ subscriptions });
  });
}
