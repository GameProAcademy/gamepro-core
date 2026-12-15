import { createHash } from 'node:crypto';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { audit } from '../lib/audit.js';
import { sellablePrices } from './catalog.js';
import type { StripeApi } from './stripe-api.js';

export interface BillingRuntime {
  /** Cliente Stripe do ambiente; ausente = Checkout/Portal indisponíveis (webhook continua). */
  stripe?: StripeApi;
  livemode: boolean;
  issuer: string;
  portalConfiguration?: string;
}

const STRIPE_LOCALE: Record<Locale, string> = {
  'pt-BR': 'pt-BR',
  'pt-PT': 'pt',
  en: 'en',
  es: 'es',
  fr: 'fr',
};

async function setting<T>(db: Db, key: 'trial_days' | 'checkout_open', fallback: T): Promise<T> {
  const [row] = await db.query<{ value: T }>('select value from billing_settings where key = $1', [
    key,
  ]);
  return row ? row.value : fallback;
}

export type CheckoutResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'unavailable' | 'invalid_price' | 'already_subscribed' | 'closed' };

/**
 * Cria uma Checkout Session **no servidor**. O preço vem só da lista fechada de preços à venda deste
 * ambiente (o navegador escolhe um ID; nunca um valor). O acesso só é concedido pelo webhook verificado.
 */
export async function createCheckout(
  db: Db,
  rt: BillingRuntime,
  input: {
    userId: string | null;
    email: string | null;
    priceId: string;
    locale: Locale;
    ip?: string;
  },
): Promise<CheckoutResult> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return { ok: false, reason: 'unavailable' };
  if (!(await setting(db, 'checkout_open', true))) return { ok: false, reason: 'closed' };
  const price = (await sellablePrices(db, rt.livemode)).find(
    (p) => p.stripe_price_id === input.priceId,
  );
  if (!price) return { ok: false, reason: 'invalid_price' };

  let customer: string | undefined;
  if (input.userId) {
    const [dup] = await db.query(
      `select 1 from billing_subscriptions s
         join billing_customers c on c.id = s.customer_id and c.user_id = $1 and c.link_status = 'linked'
         join billing_subscription_items i on i.stripe_subscription_id = s.stripe_subscription_id
        where i.stripe_product_id = $2 and s.livemode = $3 and s.access_status in ('active', 'grace', 'suspended')`,
      [input.userId, price.stripe_product_id, rt.livemode],
    );
    if (dup) return { ok: false, reason: 'already_subscribed' };
    const [c] = await db.query<{ stripe_customer_id: string }>(
      `select stripe_customer_id from billing_customers
        where user_id = $1 and link_status = 'linked' and livemode = $2
        order by created_at limit 1`,
      [input.userId, rt.livemode],
    );
    customer = c?.stripe_customer_id;
  }
  const trialDays = Number(await setting(db, 'trial_days', 0));
  const meta = {
    gamepro_origin: 'core',
    gamepro_locale: input.locale,
    ...(input.userId ? { gamepro_user_id: input.userId } : {}),
  };
  const params = {
    mode: 'subscription',
    line_items: [{ price: price.stripe_price_id, quantity: 1 }],
    success_url: `${rt.issuer}/account/subscription?checkout=success&lang=${encodeURIComponent(input.locale)}`,
    cancel_url: `${rt.issuer}/account/subscription?checkout=canceled&lang=${encodeURIComponent(input.locale)}`,
    locale: STRIPE_LOCALE[input.locale],
    allow_promotion_codes: true,
    ...(input.userId ? { client_reference_id: input.userId } : {}),
    ...(customer ? { customer } : input.email ? { customer_email: input.email } : {}),
    metadata: meta,
    subscription_data: {
      metadata: meta,
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
    },
  };
  // Cliques repetidos na mesma janela de 10 min reaproveitam a mesma sessão (idempotência da Stripe).
  const bucket = Math.floor(Date.now() / 600_000);
  const key = createHash('sha256')
    .update(
      `${input.userId ?? input.email ?? input.ip ?? 'guest'}|${price.stripe_price_id}|${bucket}`,
    )
    .digest('hex');
  const session = await rt.stripe.post('/v1/checkout/sessions', params, `checkout-${key}`);
  const url = typeof session.url === 'string' ? session.url : '';
  if (!url.startsWith('https://checkout.stripe.com/'))
    throw new Error('URL de checkout inesperada');
  await audit(db, {
    actorUserId: input.userId,
    actorType: input.userId ? 'user' : 'system',
    action: 'billing.checkout.created',
    targetType: 'stripe_price',
    targetId: price.stripe_price_id,
    outcome: 'success',
    ip: input.ip ?? null,
    metadata: { session: String(session.id), guest: !input.userId },
  });
  return { ok: true, url };
}

export async function createPortal(
  db: Db,
  rt: BillingRuntime,
  userId: string,
  locale: Locale,
): Promise<string | null> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return null;
  const [c] = await db.query<{ stripe_customer_id: string }>(
    `select stripe_customer_id from billing_customers
      where user_id = $1 and link_status = 'linked' and livemode = $2 order by created_at limit 1`,
    [userId, rt.livemode],
  );
  if (!c) return null;
  const session = await rt.stripe.post('/v1/billing_portal/sessions', {
    customer: c.stripe_customer_id,
    return_url: `${rt.issuer}/account/subscription?lang=${encodeURIComponent(locale)}`,
    locale: STRIPE_LOCALE[locale],
    ...(rt.portalConfiguration ? { configuration: rt.portalConfiguration } : {}),
  });
  const url = typeof session.url === 'string' ? session.url : '';
  if (!url.startsWith('https://billing.stripe.com/')) throw new Error('URL do portal inesperada');
  return url;
}
