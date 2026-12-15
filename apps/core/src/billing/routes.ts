import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import type { Db } from '../db/db.js';
import { effectiveEntitlements } from './entitlements.js';
import { stripeEventSchema, storeEvent } from './events.js';
import { verifyStripeSignature } from './signature.js';

export interface BillingRouteOptions {
  /** Segredos de assinatura do endpoint (rotação: vários). Vazio = webhook desligado (404). */
  webhookSecrets: string[];
  /** Modo Stripe que este ambiente aceita (staging: teste; produção: live). */
  livemode: boolean;
  now?: () => number;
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
    return reply.header('cache-control', 'no-store').send({ user: userId, entitlements });
  });

  app.get('/v1/me/subscriptions', async (req, reply) => {
    const userId = await bearerUser(provider, db, req);
    if (!userId) return unauthorized(reply);
    const subscriptions = await db.query<Record<string, unknown>>(
      `select s.stripe_subscription_id as id, s.financial_status, s.access_status, s.currency,
              s.current_period_end, s.cancel_at_period_end, s.grace_until,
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
