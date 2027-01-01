import { getPaymentMode } from './payment-mode.js';
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { audit } from '../lib/audit.js';
import { attributionMetadata, type Attribution } from './attribution.js';
import { sellablePrices } from './catalog.js';
import type { GaClient } from './ga4.js';
import type { StripeApi } from './stripe-api.js';

export interface BillingRuntime {
  /** Cliente Stripe do ambiente; ausente = Checkout/Portal indisponíveis (webhook continua). */
  stripe?: StripeApi;
  livemode: boolean;
  issuer: string;
  portalConfiguration?: string;
  /** Google Analytics pelo servidor; ausente = nada é enviado. */
  ga?: GaClient;
}

export const STRIPE_LOCALE: Record<Locale, string> = {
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

/**
 * Dias de teste grátis para esta pessoa: a configuração do Admin, e 0 para quem já fez um teste (pela conta ou
 * pelo e-mail). Visitante sem e-mail conhecido vê a oferta; a Stripe só pergunta o e-mail no checkout.
 */
export async function trialDaysFor(
  db: Db,
  livemode: boolean,
  who: { userId: string | null; email: string | null },
): Promise<number> {
  const days = Number(await setting(db, 'trial_days', 0));
  if (!(days > 0)) return 0;
  if (!who.userId && !who.email) return days;
  const [used] = await db.query(
    `select 1 from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where s.livemode = $1 and s.trial_end is not null
        and s.stripe_status not in ('incomplete', 'incomplete_expired')
        and (c.user_id = $2::uuid or c.email_normalized = lower($3::text)) limit 1`,
    [livemode, who.userId, who.email],
  );
  return used ? 0 : days;
}

export type CheckoutResult =
  | { ok: true; url: string }
  | {
      ok: false;
      reason: 'unavailable' | 'invalid_price' | 'already_subscribed' | 'closed' | 'free_mode';
    };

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
    /** De onde a pessoa veio (billing/attribution.ts). */
    attribution?: Attribution;
  },
): Promise<CheckoutResult> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return { ok: false, reason: 'unavailable' };
  if (!(await setting(db, 'checkout_open', true))) return { ok: false, reason: 'closed' };
  // Pagamento global desligado (modo gratuito): nenhuma sessão de checkout é criada.
  if ((await getPaymentMode(db)) === 'free') return { ok: false, reason: 'free_mode' };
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
  const trialDays = await trialDaysFor(db, rt.livemode, input);
  const meta = {
    gamepro_origin: 'core',
    gamepro_locale: input.locale,
    // Identificadores internos, sem dado pessoal: plano GamePro e mercado regional do preço escolhido.
    gamepro_plan: price.plan_slug,
    ...(price.market ? { gamepro_market: price.market } : {}),
    ...(input.userId ? { gamepro_user_id: input.userId } : {}),
    ...(trialDays > 0 ? { gamepro_trial: String(trialDays) } : {}),
    ...(input.attribution ? attributionMetadata(input.attribution) : {}),
  };
  const params = {
    mode: 'subscription',
    line_items: [{ price: price.stripe_price_id, quantity: 1 }],
    // Quem compra sem estar logado vê a página "Verifique seu e-mail" (estado real lido da Stripe e do Core).
    success_url: input.userId
      ? `${rt.issuer}/account/subscription?checkout=${trialDays > 0 ? 'trial' : 'success'}&lang=${encodeURIComponent(input.locale)}`
      : `${rt.issuer}/checkout/done?session_id={CHECKOUT_SESSION_ID}&lang=${encodeURIComponent(input.locale)}`,
    cancel_url: `${rt.issuer}/account/subscription?checkout=canceled&lang=${encodeURIComponent(input.locale)}`,
    locale: STRIPE_LOCALE[input.locale],
    allow_promotion_codes: true,
    // O cartão é sempre pedido, também no teste grátis: a cobrança sai sozinha no fim dele.
    payment_method_collection: 'always',
    ...(input.userId ? { client_reference_id: input.userId } : {}),
    ...(customer ? { customer } : input.email ? { customer_email: input.email } : {}),
    metadata: meta,
    subscription_data: {
      metadata: meta,
      ...(trialDays > 0
        ? {
            trial_period_days: trialDays,
            // Cartão removido durante o teste: a assinatura termina sem cobrança.
            trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
          }
        : {}),
    },
  };
  // Cliques repetidos na mesma janela de 10 min reaproveitam a mesma sessão (idempotência da Stripe). Os
  // parâmetros entram na chave: a Stripe recusa a mesma chave com um pedido diferente (outra origem, outro teste).
  const bucket = Math.floor(Date.now() / 600_000);
  const key = createHash('sha256')
    .update(
      `${input.userId ?? input.email ?? input.ip ?? 'guest'}|${price.stripe_price_id}|${bucket}|${JSON.stringify(params)}`,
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
    metadata: {
      session: String(session.id),
      guest: !input.userId,
      trial_days: trialDays,
      ...(input.attribution
        ? {
            source: input.attribution.source,
            medium: input.attribution.medium,
            campaign: input.attribution.campaign ?? null,
          }
        : {}),
    },
  });
  return { ok: true, url };
}

/**
 * Destinos do Portal do Cliente da Stripe. `home` abre a página inicial (faturas, cartões, dados fiscais);
 * os demais são deep links (flows) direto para a ação, voltando ao painel ao concluir.
 */
export type PortalFlow =
  | { type: 'home' }
  | { type: 'payment_method_update' }
  | { type: 'subscription_cancel'; subscription: string }
  | { type: 'subscription_update'; subscription: string };

/** Assinatura do usuário (neste modo) com o cliente Stripe dela; `undefined` se não for dele. */
async function ownedSubscription(
  db: Db,
  rt: BillingRuntime,
  userId: string,
  subscriptionId: string,
): Promise<{ customer: string; stripe_status: string; cancel_at_period_end: boolean } | undefined> {
  const [row] = await db.query<{
    customer: string;
    stripe_status: string;
    cancel_at_period_end: boolean;
  }>(
    `select c.stripe_customer_id as customer, s.stripe_status, s.cancel_at_period_end
       from billing_subscriptions s
       join billing_customers c on c.id = s.customer_id and c.user_id = $1 and c.link_status = 'linked'
      where s.stripe_subscription_id = $2 and s.livemode = $3`,
    [userId, subscriptionId, rt.livemode],
  );
  return row;
}

export async function createPortal(
  db: Db,
  rt: BillingRuntime,
  userId: string,
  locale: Locale,
  flow: PortalFlow = { type: 'home' },
  /** Volta para a plataforma (URL já validada pelo chamador a partir do cadastro do client). */
  returnTo?: string,
): Promise<string | null> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return null;
  let customer: string | undefined;
  if (flow.type === 'subscription_cancel' || flow.type === 'subscription_update') {
    // A assinatura tem de ser do usuário logado (nunca por ID vindo do navegador sem checagem).
    customer = (await ownedSubscription(db, rt, userId, flow.subscription))?.customer;
  } else {
    const [c] = await db.query<{ stripe_customer_id: string }>(
      `select stripe_customer_id from billing_customers
        where user_id = $1 and link_status = 'linked' and livemode = $2 order by created_at limit 1`,
      [userId, rt.livemode],
    );
    customer = c?.stripe_customer_id;
  }
  if (!customer) return null;
  const returnUrl =
    returnTo ?? `${rt.issuer}/account/subscription?lang=${encodeURIComponent(locale)}`;
  const base = {
    customer,
    return_url: returnUrl,
    locale: STRIPE_LOCALE[locale],
    ...(rt.portalConfiguration ? { configuration: rt.portalConfiguration } : {}),
  };
  const after = {
    type: 'redirect',
    redirect: { return_url: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}portal=done` },
  };
  const flowData =
    flow.type === 'payment_method_update'
      ? { type: flow.type, after_completion: after }
      : flow.type === 'subscription_cancel'
        ? {
            type: flow.type,
            subscription_cancel: { subscription: flow.subscription },
            after_completion: after,
          }
        : flow.type === 'subscription_update'
          ? {
              type: flow.type,
              subscription_update: { subscription: flow.subscription },
              after_completion: after,
            }
          : undefined;
  let session;
  try {
    session = await rt.stripe.post(
      '/v1/billing_portal/sessions',
      flowData ? { ...base, flow_data: flowData } : base,
    );
  } catch (err) {
    // Flow não habilitado na configuração do portal (ex.: troca de plano desligada): abre a página inicial.
    if (!flowData) throw err;
    session = await rt.stripe.post('/v1/billing_portal/sessions', base);
  }
  const url = typeof session.url === 'string' ? session.url : '';
  if (!url.startsWith('https://billing.stripe.com/')) throw new Error('URL do portal inesperada');
  return url;
}

/**
 * Desfaz o cancelamento agendado (`cancel_at_period_end=false`) de uma assinatura do próprio usuário.
 * A Stripe é a fonte da verdade: o estado local muda quando o webhook `customer.subscription.updated`
 * chega (e ele dispara o e-mail de cancelamento revertido).
 */
export async function reactivateSubscription(
  db: Db,
  rt: BillingRuntime,
  userId: string,
  subscriptionId: string,
  ip?: string,
): Promise<'ok' | 'not_found' | 'not_scheduled' | 'unavailable'> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return 'unavailable';
  const sub = await ownedSubscription(db, rt, userId, subscriptionId);
  if (!sub) return 'not_found';
  if (!sub.cancel_at_period_end || !['active', 'trialing'].includes(sub.stripe_status)) {
    return 'not_scheduled';
  }
  await rt.stripe.post(
    `/v1/subscriptions/${subscriptionId}`,
    { cancel_at_period_end: false },
    `reactivate-${subscriptionId}-${Math.floor(Date.now() / 600_000)}`,
  );
  await audit(db, {
    actorUserId: userId,
    actorType: 'user',
    action: 'billing.subscription.reactivate',
    targetType: 'stripe_subscription',
    targetId: subscriptionId,
    outcome: 'success',
    ip: ip ?? null,
  });
  return 'ok';
}
