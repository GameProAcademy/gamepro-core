import { recordAttribution } from './attribution.js';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { ACCOUNT_SETUP_TTL_SECONDS, issueToken } from '../identity/tokens.js';
import { createPasswordlessUser, LOCALES, normalizeEmail, type Locale } from '../identity/users.js';
import { audit } from '../lib/audit.js';
import { formatMoney } from '../mail/billing-templates.js';
import { formatDate } from '../mail/templates.js';
import { localeForCountry, normalizeCountry } from './country-locale.js';
import { syncSubscriptionGrants } from './entitlements.js';
import { enqueueEntitlementsEvent } from './entitlement-events.js';
import type { StripeEvent } from './events.js';
import { notifyAdmins, notifyUser, type BillingContext } from './notify.js';
import { deriveState, STRIPE_SUBSCRIPTION_STATUSES, type AccessStatus } from './states.js';

export interface ProcessorOptions {
  graceDays: number;
  now?: () => Date;
  /** Máximo de tentativas antes do dead-letter. */
  maxAttempts?: number;
  /** E-mails e links; ausente = não envia nada. */
  ctx?: BillingContext;
}

interface ApplyOptions {
  graceDays: number;
  now: () => Date;
  ctx?: BillingContext;
}

/** Evento real ou sintético (reconciliação, importação): o que o processador precisa saber. */
export interface EventInfo {
  id: string;
  type: string;
  livemode: boolean;
  created: number;
}

const idOf = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9]+$`));
const ref = (prefix: string) =>
  z.union([idOf(prefix), z.object({ id: idOf(prefix) }).transform((o) => o.id)]);

export const subscriptionSchema = z.object({
  id: idOf('sub'),
  customer: ref('cus'),
  status: z.enum(STRIPE_SUBSCRIPTION_STATUSES),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/)
    .nullable()
    .optional(),
  cancel_at_period_end: z.boolean().optional().default(false),
  canceled_at: z.number().int().nullable().optional(),
  current_period_end: z.number().int().nullable().optional(),
  trial_end: z.number().int().nullable().optional(),
  start_date: z.number().int().nullable().optional(),
  metadata: z.record(z.string(), z.string()).optional().default({}),
  items: z.object({
    data: z.array(
      z.object({
        price: z.object({
          id: idOf('price'),
          product: ref('prod'),
          unit_amount: z.number().int().nullable().optional(),
          currency: z.string().optional(),
          recurring: z.object({ interval: z.string() }).nullable().optional(),
        }),
        quantity: z.number().int().positive().optional().default(1),
        current_period_end: z.number().int().nullable().optional(),
      }),
    ),
  }),
});
export type StripeSubscription = z.infer<typeof subscriptionSchema>;

const checkoutSchema = z.object({
  id: z.string().regex(/^cs_[A-Za-z0-9_]+$/),
  mode: z.string(),
  customer: ref('cus').nullable().optional(),
  subscription: ref('sub').nullable().optional(),
  client_reference_id: z.string().nullable().optional(),
  locale: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.string()).nullable().optional(),
  customer_details: z
    .object({
      email: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
      address: z.object({ country: z.string().nullable().optional() }).nullable().optional(),
    })
    .nullable()
    .optional(),
});

const invoiceSchema = z.object({
  id: idOf('in'),
  customer: ref('cus'),
  subscription: ref('sub').nullable().optional(),
  status: z.string().nullable(),
  currency: z.string().regex(/^[a-z]{3}$/),
  amount_due: z.number().int(),
  amount_paid: z.number().int(),
  billing_reason: z.string().nullable().optional(),
  charge: ref('ch').nullable().optional(),
  payment_intent: ref('pi').nullable().optional(),
  hosted_invoice_url: z.string().nullable().optional(),
  invoice_pdf: z.string().nullable().optional(),
  period_end: z.number().int().nullable().optional(),
});

const upcomingSchema = z.object({
  subscription: ref('sub').nullable().optional(),
  currency: z.string().regex(/^[a-z]{3}$/),
  amount_due: z.number().int(),
  next_payment_attempt: z.number().int().nullable().optional(),
  period_end: z.number().int().nullable().optional(),
});

const refundSchema = z.object({
  id: z.string().regex(/^(re|pyr)_[A-Za-z0-9]+$/),
  charge: ref('ch').nullable().optional(),
  payment_intent: ref('pi').nullable().optional(),
  status: z.string().nullable(),
  currency: z.string().regex(/^[a-z]{3}$/),
  amount: z.number().int(),
  reason: z.string().nullable().optional(),
});

const chargeSchema = z.object({
  id: idOf('ch'),
  refunds: z
    .object({ data: z.array(refundSchema) })
    .nullable()
    .optional(),
});

const disputeSchema = z.object({
  // A Stripe usa `du_` hoje e `dp_` em disputas antigas.
  id: idOf('(?:dp|du)'),
  charge: ref('ch').nullable().optional(),
  payment_intent: ref('pi').nullable().optional(),
  status: z.string(),
  currency: z.string().regex(/^[a-z]{3}$/),
  amount: z.number().int(),
  reason: z.string().nullable().optional(),
});

/** Estados de disputa em que o acesso pago fica retido. */
const DISPUTE_OPEN = new Set([
  'warning_needs_response',
  'warning_under_review',
  'needs_response',
  'under_review',
]);

const INTERVALS = new Set(['day', 'week', 'month', 'year']);
/** Ciclo do preço ("plan_type" mensal/anual das receitas do WordPress). */
function intervalOf(recurring: { interval: string } | null | undefined): string | null {
  return recurring && INTERVALS.has(recurring.interval) ? recurring.interval : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function pickLocale(value: string | null | undefined): Locale {
  if (!value) return 'pt-BR';
  const exact = LOCALES.find((l) => l.toLowerCase() === value.toLowerCase());
  if (exact) return exact;
  const base = value.slice(0, 2).toLowerCase();
  return base === 'en' ? 'en' : base === 'es' ? 'es' : base === 'fr' ? 'fr' : 'pt-BR';
}

/** Garante a linha do cliente (sem vínculo por padrão). */
export async function ensureCustomer(tx: Db, stripeCustomerId: string, livemode: boolean) {
  await tx.query(
    `insert into billing_customers (stripe_customer_id, livemode) values ($1, $2)
     on conflict (stripe_customer_id) do nothing`,
    [stripeCustomerId, livemode],
  );
  const [row] = await tx.query<{ id: string; user_id: string | null; link_status: string }>(
    'select id, user_id, link_status from billing_customers where stripe_customer_id = $1',
    [stripeCustomerId],
  );
  if (!row) throw new Error('billing_customer ausente após upsert');
  return row;
}

async function linkedUser(tx: Db, subscriptionId: string) {
  const [row] = await tx.query<{
    user_id: string | null;
    origin: string;
    currency: string | null;
    notified: Record<string, unknown>;
  }>(
    `select c.user_id, s.origin, s.currency, s.notified
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where s.stripe_subscription_id = $1 and c.link_status = 'linked'`,
    [subscriptionId],
  );
  return row;
}

/** Cliente pode receber e-mail de cobrança? Legado só depois da virada (evita duplicar com o WordPress). */
function customerEmailsAllowed(origin: string, ctx: BillingContext | undefined): boolean {
  return Boolean(ctx) && (origin !== 'legacy_wordpress' || Boolean(ctx?.legacyCustomerEmails));
}

async function planLabel(tx: Db, subscriptionId: string): Promise<string | undefined> {
  const [row] = await tx.query<{ names: string | null }>(
    // Nome do plano GamePro (ex.: "Passe GamePro"); sem plano, o nome do produto na Stripe.
    `select string_agg(coalesce(pl.name, p.name, i.stripe_product_id), ', ') as names
       from billing_subscription_items i
       join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
       left join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
       left join gamepro_plans pl on pl.id = pp.plan_id
       left join billing_products p on p.stripe_product_id = i.stripe_product_id
      where i.stripe_subscription_id = $1`,
    [subscriptionId],
  );
  return row?.names ?? undefined;
}

/** Marca um aviso único da assinatura; devolve false se já tinha sido enviado. */
async function markOnce(tx: Db, subscriptionId: string, key: string): Promise<boolean> {
  const rows = await tx.query<{ ok: boolean }>(
    `update billing_subscriptions set notified = notified || jsonb_build_object($2::text, now())
      where stripe_subscription_id = $1 and not (notified ? $2) returning true as ok`,
    [subscriptionId, key],
  );
  return rows.length > 0;
}

/** Fim do teste e valor que será cobrado, para os e-mails do teste grátis. */
async function trialTerms(
  tx: Db,
  subscriptionId: string | null | undefined,
): Promise<(l: Locale) => { date?: string; amount?: string }> {
  const [r] = await tx.query<{
    trial_end: string | null;
    total: string | null;
    cur: string | null;
  }>(
    `select s.trial_end,
            (select sum(i.unit_amount * i.quantity) from billing_subscription_items i
              where i.stripe_subscription_id = s.stripe_subscription_id) as total,
            coalesce(s.currency, (select max(i.currency) from billing_subscription_items i
              where i.stripe_subscription_id = s.stripe_subscription_id)) as cur
       from billing_subscriptions s where s.stripe_subscription_id = $1`,
    [subscriptionId ?? ''],
  );
  return (l) => ({
    date: r?.trial_end ? formatDate(new Date(r.trial_end), l) : undefined,
    amount: r?.total && r.cur ? formatMoney(Number(r.total), r.cur, l) : undefined,
  });
}

async function notifySubscription(
  tx: Db,
  opts: ApplyOptions,
  subscriptionId: string,
  key: string | null,
  template: Parameters<typeof notifyUser>[3],
  extra: (locale: Locale) => Record<string, string | undefined> = () => ({}),
): Promise<boolean> {
  const owner = await linkedUser(tx, subscriptionId);
  if (!owner?.user_id || !customerEmailsAllowed(owner.origin, opts.ctx)) return false;
  // Assinatura excluída da migração por decisão do dono: nenhuma mensagem por ela.
  if (await subscriptionExcluded(tx, subscriptionId)) return false;
  if (key && !(await markOnce(tx, subscriptionId, key))) return false;
  const plan = await planLabel(tx, subscriptionId);
  const issuer = opts.ctx?.issuer ?? '';
  await notifyUser(tx, opts.ctx, owner.user_id, template, (c) => ({
    plan,
    url: `${issuer}/account/subscription?lang=${encodeURIComponent(c.locale)}`,
    ...extra(c.locale),
  }));
  return true;
}

/** Assinatura começou: confirma o pagamento ou, no teste grátis, diz quando e quanto será cobrado. */
async function notifyStarted(
  tx: Db,
  opts: ApplyOptions,
  subscriptionId: string,
  stripeStatus: string,
): Promise<void> {
  if (stripeStatus === 'trialing') {
    const terms = await trialTerms(tx, subscriptionId);
    await notifySubscription(tx, opts, subscriptionId, 'started', 'billing_trial_started', terms);
  } else {
    await notifySubscription(tx, opts, subscriptionId, 'started', 'billing_subscription_started');
  }
}

export async function applySubscription(
  tx: Db,
  event: EventInfo,
  raw: unknown,
  opts: ApplyOptions,
  origin: 'core' | 'stripe' | 'legacy_wordpress' = 'stripe',
): Promise<'applied' | 'stale'> {
  const sub = subscriptionSchema.parse(raw);
  const customer = await ensureCustomer(tx, sub.customer, event.livemode);
  const [prev] = await tx.query<{
    stripe_status: string;
    access_status: AccessStatus;
    past_due_since: string | null;
    last_event_created: string;
    cancel_at_period_end: boolean;
    current_period_end: string | null;
  }>(
    `select stripe_status, access_status, past_due_since, last_event_created, cancel_at_period_end,
            current_period_end
       from billing_subscriptions where stripe_subscription_id = $1 for update`,
    [sub.id],
  );
  // Fora de ordem: um evento mais antigo que o último aplicado não sobrescreve o estado.
  if (prev && Number(prev.last_event_created) > event.created) return 'stale';
  const prevPrices = prev
    ? (
        await tx.query<{ stripe_price_id: string }>(
          'select stripe_price_id from billing_subscription_items where stripe_subscription_id = $1 order by 1',
          [sub.id],
        )
      ).map((r) => r.stripe_price_id)
    : [];

  const derived = deriveState(
    sub.status,
    prev?.past_due_since ? new Date(prev.past_due_since) : null,
    new Date(event.created * 1000),
    opts.now(),
    opts.graceDays,
  );
  const periodEnds = sub.items.data
    .map((i) => i.current_period_end)
    .filter((v): v is number => typeof v === 'number');
  const periodEnd = sub.current_period_end ?? (periodEnds.length ? Math.max(...periodEnds) : null);
  const effectiveOrigin = sub.metadata.gamepro_origin === 'core' ? 'core' : origin;

  await tx.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status,
        financial_status, access_status, currency, current_period_end, cancel_at_period_end, canceled_at,
        past_due_since, grace_until, last_event_created, origin, trial_end, started_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     on conflict (stripe_subscription_id) do update set
        customer_id = excluded.customer_id, stripe_status = excluded.stripe_status,
        financial_status = excluded.financial_status, access_status = excluded.access_status,
        currency = excluded.currency, current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end, canceled_at = excluded.canceled_at,
        past_due_since = excluded.past_due_since, grace_until = excluded.grace_until,
        last_event_created = excluded.last_event_created, trial_end = excluded.trial_end,
        started_at = coalesce(excluded.started_at, billing_subscriptions.started_at), updated_at = now()`,
    [
      sub.id,
      customer.id,
      event.livemode,
      sub.status,
      derived.financial,
      derived.access,
      sub.currency ?? null,
      periodEnd === null ? null : new Date(periodEnd * 1000),
      sub.cancel_at_period_end,
      sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
      derived.pastDueSince,
      derived.graceUntil,
      event.created,
      effectiveOrigin,
      sub.trial_end ? new Date(sub.trial_end * 1000) : null,
      sub.start_date ? new Date(sub.start_date * 1000) : null,
    ],
  );
  await recordAttribution(tx, sub.id, event.livemode, sub.metadata);
  await tx.query('delete from billing_subscription_items where stripe_subscription_id = $1', [
    sub.id,
  ]);
  for (const item of sub.items.data) {
    await tx.query(
      `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id, quantity,
          recurring_interval, unit_amount, currency)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (stripe_subscription_id, stripe_price_id) do update set quantity = excluded.quantity,
          recurring_interval = excluded.recurring_interval, unit_amount = excluded.unit_amount,
          currency = excluded.currency`,
      [
        sub.id,
        item.price.id,
        item.price.product,
        item.quantity,
        intervalOf(item.price.recurring),
        item.price.unit_amount ?? null,
        item.price.currency && /^[a-z]{3}$/.test(item.price.currency) ? item.price.currency : null,
      ],
    );
  }
  if (!prev || prev.stripe_status !== sub.status || prev.access_status !== derived.access) {
    await tx.query(
      `insert into billing_subscription_history (stripe_subscription_id, from_stripe_status, to_stripe_status,
          from_access_status, to_access_status, stripe_event_id)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        sub.id,
        prev?.stripe_status ?? null,
        sub.status,
        prev?.access_status ?? null,
        derived.access,
        event.id,
      ],
    );
  }
  await syncSubscriptionGrants(tx, sub.id, `stripe:${event.type}:${event.id}`);
  // O resumo da assinatura (renovação, cancelamento agendado, troca de plano) faz parte da foto enviada às
  // plataformas: avisa também quando só isso mudou, sem mudança de direito.
  const [nowSub] = await tx.query<{ current_period_end: string | null }>(
    'select current_period_end from billing_subscriptions where stripe_subscription_id = $1',
    [sub.id],
  );
  const nowPrices = sub.items.data.map((i) => i.price.id).sort();
  if (
    prev &&
    prev.access_status === derived.access &&
    (prev.cancel_at_period_end !== sub.cancel_at_period_end ||
      String(prev.current_period_end ?? '') !== String(nowSub?.current_period_end ?? '') ||
      prev.stripe_status !== sub.status ||
      prevPrices.join() !== nowPrices.join())
  ) {
    const owner = await linkedUser(tx, sub.id);
    if (owner?.user_id) {
      const apps = await tx.query<{ app_key: string }>(
        `select distinct app_key from entitlement_grants where user_id = $1 and source_id = $2`,
        [owner.user_id, sub.id],
      );
      if (apps.length)
        await enqueueEntitlementsEvent(
          tx,
          owner.user_id,
          apps.map((a) => a.app_key),
        );
    }
  }

  // Avisos (cada um uma vez por transição; reconciliação/importação não notifica).
  if (event.id.startsWith('evt_')) {
    const before = prev?.access_status;
    const after = derived.access;
    const graceText = (l: Locale) =>
      derived.graceUntil ? formatDate(derived.graceUntil, l) : undefined;
    if (after === 'active' && before !== 'active') {
      if (before === 'grace' || before === 'suspended') {
        await notifySubscription(tx, opts, sub.id, null, 'billing_access_restored');
      } else {
        await notifyStarted(tx, opts, sub.id, sub.status);
      }
    } else if (after === 'suspended' && (before === 'active' || before === 'grace')) {
      await notifySubscription(tx, opts, sub.id, null, 'billing_access_suspended');
    } else if (after === 'ended' && before && before !== 'ended' && before !== 'none') {
      await notifySubscription(tx, opts, sub.id, 'ended', 'billing_subscription_canceled');
    } else if (after === 'grace' && before !== 'grace') {
      await notifySubscription(tx, opts, sub.id, null, 'billing_payment_failed', (l) => ({
        graceUntil: graceText(l),
      }));
    }
    if (prev && after === 'active' && prev.cancel_at_period_end !== sub.cancel_at_period_end) {
      await notifySubscription(
        tx,
        opts,
        sub.id,
        null,
        sub.cancel_at_period_end
          ? 'billing_cancellation_scheduled'
          : 'billing_cancellation_reverted',
        (l) => ({ date: periodEnd ? formatDate(new Date(periodEnd * 1000), l) : undefined }),
      );
    }
    if (prev && prevPrices.length && prevPrices.join() !== nowPrices.join() && after === 'active') {
      await notifySubscription(tx, opts, sub.id, null, 'billing_plan_changed');
    }
  }
  return 'applied';
}

/**
 * Checkout concluído. Ordem de decisão (sem tomada de conta por e-mail):
 * 1. `client_reference_id` de um GamePro ID ativo → vincula (ou registra conflito se o cliente já é de outro);
 * 2. sem referência e e-mail sem conta → cria GamePro ID sem senha e envia link para definir a senha;
 * 3. sem referência e e-mail que já tem conta → `pending` e link de reivindicação para esse e-mail.
 */
const customerSchema = z.object({
  id: z.string().regex(/^cus_[A-Za-z0-9]+$/),
  email: z.string().nullable().optional(),
  address: z.object({ country: z.string().nullable().optional() }).nullable().optional(),
  preferred_locales: z.array(z.string()).nullable().optional(),
  deleted: z.boolean().optional(),
});

/** Idioma preferido na Stripe → idioma do GamePro (só os cinco suportados). */
export function localeFromStripe(list: string[] | null | undefined): string | null {
  for (const raw of list ?? []) {
    const v = raw.toLowerCase();
    if (v === 'pt-br') return 'pt-BR';
    if (v === 'pt-pt' || v === 'pt') return 'pt-PT';
    if (v.startsWith('en')) return 'en';
    if (v.startsWith('es')) return 'es';
    if (v.startsWith('fr')) return 'fr';
  }
  return null;
}

/**
 * `customer.created` / `customer.updated`: copia e-mail, país e idioma para o espelho. Nunca vincula conta
 * (o e-mail não prova controle da conta). Evento mais antigo que o último aplicado é ignorado.
 */
async function applyCustomer(tx: Db, event: EventInfo, raw: unknown): Promise<void> {
  const c = customerSchema.parse(raw);
  const row = await ensureCustomer(tx, c.id, event.livemode);
  const email = c.email?.trim() ? normalizeEmail(c.email) : null;
  await tx.query(
    `update billing_customers
        set email_normalized = coalesce($2, email_normalized), country = coalesce($3, country),
            preferred_locale = coalesce($4, preferred_locale), last_customer_event = $5, updated_at = now()
      where id = $1 and last_customer_event <= $5`,
    [
      row.id,
      email,
      normalizeCountry(c.address?.country) ?? null,
      localeFromStripe(c.preferred_locales),
      event.created,
    ],
  );
}

/** Pagamento assíncrono (boleto, débito) recusado: nada é concedido; fica registrado para o suporte. */
async function applyCheckoutFailed(tx: Db, event: EventInfo, raw: unknown): Promise<void> {
  const cs = checkoutSchema.parse(raw);
  await audit(tx, {
    actorType: 'system',
    action: 'billing.checkout.async_payment_failed',
    targetType: 'stripe_checkout_session',
    targetId: cs.id,
    outcome: 'failure',
    metadata: { event: event.id, livemode: event.livemode, customer: cs.customer ?? null },
  });
}

/** Nome do plano GamePro e plataformas liberadas (para o e-mail de boas-vindas). */
async function planOfCheckout(
  tx: Db,
  metaSlug: string | undefined,
  subscriptionId: string | null | undefined,
): Promise<{ name: string; platforms: string } | null> {
  let slug = metaSlug && /^[a-z][a-z0-9_]{1,47}$/.test(metaSlug) ? metaSlug : undefined;
  // Sem a metadata do Core (checkout criado fora dele): o plano do preço da assinatura.
  if (!slug && subscriptionId) {
    const [p] = await tx.query<{ slug: string }>(
      `select pl.slug from billing_subscription_items i
         join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
         join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
         join gamepro_plans pl on pl.id = pp.plan_id
        where i.stripe_subscription_id = $1 limit 1`,
      [subscriptionId],
    );
    slug = p?.slug;
  }
  if (!slug) return null;
  const [row] = await tx.query<{ name: string; platforms: string | null }>(
    `select pl.name,
            (select string_agg(distinct a.name, ', ') from gamepro_plan_entitlements e
               join billing_applications a on a.app_key = e.app_key and a.active and a.launch_status = 'enabled'
              where e.plan_id = pl.id and e.active and e.entitlement_key = 'all_access') as platforms
       from gamepro_plans pl where pl.slug = $1`,
    [slug],
  );
  return row ? { name: row.name, platforms: row.platforms ?? '' } : null;
}

async function applyCheckout(
  tx: Db,
  event: EventInfo,
  raw: unknown,
  opts: ApplyOptions,
): Promise<void> {
  const cs = checkoutSchema.parse(raw);
  if (!cs.customer) return;
  const customer = await ensureCustomer(tx, cs.customer, event.livemode);
  const email = cs.customer_details?.email?.trim() ?? null;
  const country = normalizeCountry(cs.customer_details?.address?.country);
  if (email || country) {
    await tx.query(
      `update billing_customers set email_normalized = coalesce($2, email_normalized),
          country = coalesce($3, country), updated_at = now() where id = $1`,
      [customer.id, email ? normalizeEmail(email) : null, country ?? null],
    );
  }
  const ref = cs.client_reference_id ?? null;
  const [user] =
    ref && UUID.test(ref)
      ? await tx.query<{ id: string }>(`select id from users where id = $1 and status = 'active'`, [
          ref,
        ])
      : [];

  let status: 'linked' | 'conflict' | 'pending';
  let method: 'checkout' | 'auto_created' = 'checkout';
  let linkUser: string | null = null;
  let reason: string;
  if (customer.link_status === 'linked' && customer.user_id) {
    if (user && user.id !== customer.user_id) {
      status = 'conflict';
      reason = 'cliente Stripe já vinculado a outro GamePro ID';
      linkUser = user.id;
    } else {
      status = 'linked';
      linkUser = customer.user_id;
      reason = `checkout ${cs.id}`;
    }
  } else if (user) {
    status = 'linked';
    linkUser = user.id;
    reason = `checkout ${cs.id}`;
  } else if (email) {
    // Conta nova: idioma pelo país da cobrança (mesma regra das receitas do WordPress); sem país, o idioma
    // escolhido no checkout. Conta existente nunca tem o idioma trocado (é escolha do usuário).
    const locale =
      localeForCountry(country) ?? pickLocale(cs.metadata?.gamepro_locale ?? cs.locale);
    const created = await createPasswordlessUser(tx, {
      email,
      displayName: cs.customer_details?.name ?? email.split('@')[0] ?? 'GamePro',
      locale,
      country,
    });
    if (created) {
      status = 'linked';
      method = 'auto_created';
      linkUser = created;
      reason = `GamePro ID criado após pagamento confirmado (${cs.id})`;
      await audit(tx, {
        actorType: 'system',
        action: 'billing.account.auto_created',
        targetType: 'user',
        targetId: created,
        outcome: 'success',
        metadata: { checkout: cs.id, event: event.id },
      });
      // Boas-vindas: link de acesso de uso único (24 h) + link para definir a senha (72 h). Os dois só
      // existem em claro no e-mail; no banco ficam como hash.
      const token = await issueToken(
        tx,
        created,
        'password_reset',
        null,
        undefined,
        ACCOUNT_SETUP_TTL_SECONDS,
      );
      const welcome = await issueToken(tx, created, 'welcome_login');
      if (token && opts.ctx) {
        const issuer = opts.ctx.issuer;
        const plan = await planOfCheckout(tx, cs.metadata?.gamepro_plan, cs.subscription);
        const trial = Number(cs.metadata?.gamepro_trial ?? 0) > 0;
        const terms = trial ? await trialTerms(tx, cs.subscription) : undefined;
        const template = trial ? 'billing_trial_account_created' : 'billing_account_created';
        await notifyUser(tx, opts.ctx, created, template, (c) => ({
          ...(terms ? terms(c.locale) : {}),
          url: welcome
            ? `${issuer}/welcome?token=${welcome}&lang=${encodeURIComponent(c.locale)}`
            : `${issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(c.locale)}`,
          ...(welcome
            ? {
                secondaryUrl: `${issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(c.locale)}`,
              }
            : {}),
          ...(plan ? { plan: plan.name, platforms: plan.platforms } : {}),
        }));
      }
    } else {
      status = 'pending';
      reason = 'e-mail já tem GamePro ID: vínculo exige login do dono (link de reivindicação)';
      const [owner] = await tx.query<{ user_id: string }>(
        `select e.user_id from user_emails e join users u on u.id = e.user_id and u.status = 'active'
          where e.email_normalized = $1`,
        [normalizeEmail(email)],
      );
      if (owner && opts.ctx) {
        const token = await issueToken(tx, owner.user_id, 'billing_claim', null, customer.id);
        if (token) {
          const issuer = opts.ctx.issuer;
          await notifyUser(tx, opts.ctx, owner.user_id, 'billing_claim_subscription', (c) => ({
            url: `${issuer}/account/subscription/claim?token=${token}&lang=${encodeURIComponent(c.locale)}`,
          }));
        }
      }
    }
  } else {
    status = 'pending';
    reason = 'checkout sem GamePro ID nem e-mail';
  }

  const changed =
    status !== customer.link_status || (status === 'linked' && customer.user_id !== linkUser);
  if (changed) {
    if (status !== 'conflict') {
      await tx.query(
        `update billing_customers set link_status = $2, user_id = $3, updated_at = now() where id = $1`,
        [customer.id, status, status === 'linked' ? linkUser : null],
      );
    }
    await tx.query(
      `insert into billing_customer_links (customer_id, user_id, method, status, reason)
       values ($1, $2, $3, $4, $5)`,
      [customer.id, linkUser, method, status, reason],
    );
    await audit(tx, {
      actorType: 'system',
      action: 'billing.customer.link',
      targetType: 'billing_customer',
      targetId: customer.id,
      outcome: status === 'conflict' ? 'denied' : 'success',
      metadata: { status, method, event: event.id },
    });
  }
  // País do perfil vem da cobrança quando o usuário ainda não informou (nunca sobrescreve a escolha dele).
  if (status === 'linked' && linkUser && country) {
    await tx.query('update user_profiles set country = $2 where user_id = $1 and country is null', [
      linkUser,
      country,
    ]);
  }
  // Grants dependem do vínculo: reavalia as assinaturas deste cliente.
  const subs = await tx.query<{
    stripe_subscription_id: string;
    access_status: AccessStatus;
    stripe_status: string;
  }>(
    'select stripe_subscription_id, access_status, stripe_status from billing_subscriptions where customer_id = $1',
    [customer.id],
  );
  for (const s of subs) {
    await syncSubscriptionGrants(tx, s.stripe_subscription_id, `stripe:${event.type}:${event.id}`);
    if (status === 'linked' && s.access_status === 'active' && event.id.startsWith('evt_')) {
      await notifyStarted(tx, opts, s.stripe_subscription_id, s.stripe_status);
    }
  }
}

async function applyInvoice(
  tx: Db,
  event: EventInfo,
  raw: unknown,
  opts: ApplyOptions,
): Promise<void> {
  const inv = invoiceSchema.parse(raw);
  const customer = await ensureCustomer(tx, inv.customer, event.livemode);
  const hosted =
    inv.hosted_invoice_url && inv.hosted_invoice_url.startsWith('https://')
      ? inv.hosted_invoice_url
      : null;
  const pdf = inv.invoice_pdf && inv.invoice_pdf.startsWith('https://') ? inv.invoice_pdf : null;
  await tx.query(
    `insert into billing_invoices (stripe_invoice_id, customer_id, stripe_subscription_id, livemode, status,
        currency, amount_due, amount_paid, billing_reason, last_event_created, stripe_charge_id,
        stripe_payment_intent_id, hosted_invoice_url, period_end, invoice_pdf)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     on conflict (stripe_invoice_id) do update set
        status = excluded.status, amount_due = excluded.amount_due, amount_paid = excluded.amount_paid,
        stripe_charge_id = coalesce(excluded.stripe_charge_id, billing_invoices.stripe_charge_id),
        stripe_payment_intent_id = coalesce(excluded.stripe_payment_intent_id, billing_invoices.stripe_payment_intent_id),
        hosted_invoice_url = coalesce(excluded.hosted_invoice_url, billing_invoices.hosted_invoice_url),
        invoice_pdf = coalesce(excluded.invoice_pdf, billing_invoices.invoice_pdf),
        last_event_created = excluded.last_event_created, updated_at = now()
      where billing_invoices.last_event_created <= excluded.last_event_created`,
    [
      inv.id,
      customer.id,
      inv.subscription ?? null,
      event.livemode,
      inv.status ?? 'unknown',
      inv.currency,
      inv.amount_due,
      inv.amount_paid,
      inv.billing_reason ?? null,
      event.created,
      inv.charge ?? null,
      inv.payment_intent ?? null,
      hosted,
      inv.period_end ? new Date(inv.period_end * 1000) : null,
      pdf,
    ],
  );
  if (!inv.subscription) return;
  await trackPaymentIssue(tx, inv.subscription, event);
  if (!event.id.startsWith('evt_')) return;
  const amount = (l: Locale) => formatMoney(inv.amount_paid || inv.amount_due, inv.currency, l);
  const date = (l: Locale) => formatDate(new Date(event.created * 1000), l);
  const withUrl = (l: Locale) => ({ amount: amount(l), date: date(l), url: hosted ?? undefined });
  if (
    (event.type === 'invoice.paid' || event.type === 'invoice.payment_succeeded') &&
    inv.amount_paid > 0
  ) {
    await notifySubscription(
      tx,
      opts,
      inv.subscription,
      `paid:${inv.id}`,
      'billing_payment_succeeded',
      withUrl,
    );
  } else if (event.type === 'invoice.payment_action_required') {
    await notifySubscription(
      tx,
      opts,
      inv.subscription,
      `action:${inv.id}`,
      'billing_payment_action_required',
      withUrl,
    );
  }
}

async function subscriptionExcluded(tx: Db, subscriptionId: string): Promise<boolean> {
  const [r] = await tx.query(
    `select 1 from billing_migration_exclusions where stripe_subscription_id = $1`,
    [subscriptionId],
  );
  return Boolean(r);
}

/**
 * Último problema de cobrança da assinatura (só o tipo; nenhum dado de cartão). Explica o aviso de
 * pagamento nas plataformas: recusa → "pagamento recusado"; pagamento confirmado limpa o aviso.
 * Eventos atrasados não sobrescrevem um estado mais novo.
 */
async function trackPaymentIssue(tx: Db, subscriptionId: string, event: EventInfo): Promise<void> {
  const at = new Date(event.created * 1000);
  const issue =
    event.type === 'invoice.payment_failed'
      ? 'payment_failed'
      : event.type === 'invoice.payment_action_required'
        ? 'action_required'
        : event.type === 'invoice.paid' || event.type === 'invoice.payment_succeeded'
          ? null
          : undefined;
  if (issue === undefined) return;
  const rows = await tx.query<{ user_id: string | null }>(
    `update billing_subscriptions s set last_payment_issue = $2, last_payment_issue_at = $3, updated_at = now()
       from billing_customers c
      where s.stripe_subscription_id = $1 and c.id = s.customer_id
        and (s.last_payment_issue_at is null or s.last_payment_issue_at <= $3)
        and s.last_payment_issue is distinct from $2
      returning c.user_id`,
    [subscriptionId, issue, at],
  );
  const userId = rows[0]?.user_id;
  if (!userId) return;
  // O aviso faz parte da foto enviada às plataformas: reenviar mesmo sem mudança de direito.
  const apps = await tx.query<{ app_key: string }>(
    `select distinct app_key from entitlement_grants where user_id = $1 and source_id = $2`,
    [userId, subscriptionId],
  );
  if (apps.length)
    await enqueueEntitlementsEvent(
      tx,
      userId,
      apps.map((a) => a.app_key),
    );
}

async function applyUpcoming(tx: Db, raw: unknown, opts: ApplyOptions): Promise<void> {
  const up = upcomingSchema.parse(raw);
  if (!up.subscription) return;
  const when = up.next_payment_attempt ?? up.period_end ?? null;
  await notifySubscription(
    tx,
    opts,
    up.subscription,
    `renewal:${when ?? 'na'}`,
    'billing_renewal_upcoming',
    (l) => ({
      amount: formatMoney(up.amount_due, up.currency, l),
      date: when ? formatDate(new Date(when * 1000), l) : undefined,
    }),
  );
}

/** Assinatura de uma cobrança (via fatura), para reembolsos e disputas. */
async function subscriptionOfPayment(
  tx: Db,
  charge: string | null | undefined,
  paymentIntent: string | null | undefined,
): Promise<string | null> {
  if (!charge && !paymentIntent) return null;
  const [row] = await tx.query<{ stripe_subscription_id: string | null }>(
    `select stripe_subscription_id from billing_invoices
      where (stripe_charge_id = $1 and $1::text is not null)
         or (stripe_payment_intent_id = $2 and $2::text is not null)
      order by updated_at desc limit 1`,
    [charge ?? null, paymentIntent ?? null],
  );
  return row?.stripe_subscription_id ?? null;
}

async function upsertRefund(
  tx: Db,
  event: EventInfo,
  r: z.infer<typeof refundSchema>,
  opts: ApplyOptions,
) {
  const subId = await subscriptionOfPayment(tx, r.charge, r.payment_intent);
  await tx.query(
    `insert into billing_refunds (stripe_refund_id, stripe_charge_id, livemode, status, currency, amount, reason,
        stripe_subscription_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (stripe_refund_id) do update set status = excluded.status,
        stripe_subscription_id = coalesce(billing_refunds.stripe_subscription_id, excluded.stripe_subscription_id),
        updated_at = now()`,
    [
      r.id,
      r.charge ?? null,
      event.livemode,
      r.status ?? 'unknown',
      r.currency,
      r.amount,
      r.reason ?? null,
      subId,
    ],
  );
  if (r.status !== 'succeeded' || !subId || !event.id.startsWith('evt_')) return;
  const first = await tx.query(
    `update billing_refunds set notified_at = now() where stripe_refund_id = $1 and notified_at is null
     returning 1`,
    [r.id],
  );
  if (!first.length) return;
  await notifySubscription(tx, opts, subId, null, 'billing_refund_issued', (l) => ({
    amount: formatMoney(r.amount, r.currency, l),
  }));
}

async function applyDispute(
  tx: Db,
  event: EventInfo,
  raw: unknown,
  opts: ApplyOptions,
): Promise<void> {
  const d = disputeSchema.parse(raw);
  const subId = await subscriptionOfPayment(tx, d.charge, d.payment_intent);
  await tx.query(
    `insert into billing_disputes (stripe_dispute_id, stripe_charge_id, livemode, status, currency, amount, reason,
        stripe_payment_intent_id, stripe_subscription_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (stripe_dispute_id) do update set status = excluded.status,
        stripe_subscription_id = coalesce(billing_disputes.stripe_subscription_id, excluded.stripe_subscription_id),
        updated_at = now()`,
    [
      d.id,
      d.charge ?? null,
      event.livemode,
      d.status,
      d.currency,
      d.amount,
      d.reason ?? null,
      d.payment_intent ?? null,
      subId,
    ],
  );
  const open = DISPUTE_OPEN.has(d.status);
  await audit(tx, {
    actorType: 'system',
    action: 'billing.dispute',
    targetType: 'billing_dispute',
    targetId: d.id,
    outcome: 'success',
    metadata: { status: d.status, subscription: subId, event: event.id },
  });
  if (!subId) {
    // Sem fatura conhecida para a cobrança: alerta o Admin (revisão manual), sem mexer em acesso.
    if (event.type === 'charge.dispute.created') {
      await notifyAdmins(tx, opts.ctx, 'billing_admin_dispute_alert', { reference: d.id });
    }
    return;
  }
  const [cur] = await tx.query<{ dispute_hold: boolean }>(
    'select dispute_hold from billing_subscriptions where stripe_subscription_id = $1',
    [subId],
  );
  if (!cur) return;
  // Retém enquanto aberta; libera só quando ganha (ou aviso encerrado). Perdida: retém (o dinheiro voltou ao
  // cliente), mesmo se a disputa chegar aqui já encerrada, sem o evento de abertura; libera só o Admin.
  const release = d.status === 'won' || d.status === 'warning_closed';
  const nextHold = open || d.status === 'lost' ? true : release ? false : cur.dispute_hold;
  if (nextHold === cur.dispute_hold) return;
  await tx.query(
    `update billing_subscriptions set dispute_hold = $2, updated_at = now() where stripe_subscription_id = $1`,
    [subId, nextHold],
  );
  await syncSubscriptionGrants(tx, subId, `dispute:${d.id}:${d.status}`);
  if (nextHold) {
    await notifyAdmins(tx, opts.ctx, 'billing_admin_dispute_alert', {
      reference: `${d.id} / ${subId}`,
    });
    await notifySubscription(tx, opts, subId, null, 'billing_dispute_access_paused');
  } else {
    await notifySubscription(tx, opts, subId, null, 'billing_dispute_access_restored');
  }
}

/** Aplica um evento. Retorna `ignored` para tipos que o Core não trata. */
export async function applyEvent(
  tx: Db,
  event: StripeEvent,
  opts: ApplyOptions,
): Promise<'processed' | 'ignored'> {
  const obj = event.data.object;
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      await applySubscription(tx, event, obj, opts);
      return 'processed';
    case 'customer.subscription.trial_will_end': {
      const sub = subscriptionSchema.parse(obj);
      // Quem já cancelou durante o teste não será cobrado: não recebe o aviso de cobrança.
      if (sub.cancel_at_period_end) return 'processed';
      const terms = await trialTerms(tx, sub.id);
      await notifySubscription(tx, opts, sub.id, 'trial_end', 'billing_trial_will_end', (l) => ({
        ...terms(l),
        ...(sub.trial_end ? { date: formatDate(new Date(sub.trial_end * 1000), l) } : {}),
      }));
      return 'processed';
    }
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await applyCheckout(tx, event, obj, opts);
      return 'processed';
    case 'checkout.session.async_payment_failed':
      await applyCheckoutFailed(tx, event, obj);
      return 'processed';
    case 'customer.created':
    case 'customer.updated':
      await applyCustomer(tx, event, obj);
      return 'processed';
    case 'invoice.created':
    case 'invoice.finalized':
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
    case 'invoice.payment_failed':
    case 'invoice.payment_action_required':
    case 'invoice.voided':
    case 'invoice.marked_uncollectible':
      await applyInvoice(tx, event, obj, opts);
      return 'processed';
    case 'invoice.upcoming':
      await applyUpcoming(tx, obj, opts);
      return 'processed';
    case 'charge.refunded': {
      const ch = chargeSchema.parse(obj);
      for (const r of ch.refunds?.data ?? []) await upsertRefund(tx, event, r, opts);
      return 'processed';
    }
    case 'refund.created':
    case 'refund.updated':
    case 'charge.refund.updated':
      await upsertRefund(tx, event, refundSchema.parse(obj), opts);
      return 'processed';
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed':
      await applyDispute(tx, event, obj, opts);
      return 'processed';
    default:
      return 'ignored';
  }
}

/** Chave da trava do processador de eventos (número fixo, sem outro uso no banco). */
const EVENTS_LOCK = 710_103;

/**
 * Processa eventos pendentes, um por transação. Falha → retentativa com backoff exponencial;
 * após `maxAttempts`, `dead` (dead-letter, reprocessável pelo Admin, com alerta). Nunca perde o evento bruto.
 */
export async function processPendingEvents(
  db: Db,
  options: ProcessorOptions,
  limit = 50,
): Promise<{ processed: number; ignored: number; failed: number }> {
  const opts: ApplyOptions = {
    graceDays: options.graceDays,
    now: options.now ?? (() => new Date()),
    ctx: options.ctx,
  };
  const maxAttempts = options.maxAttempts ?? 8;
  const result = { processed: 0, ignored: 0, failed: 0 };
  for (let i = 0; i < limit; i++) {
    const outcome = await db.transaction(async (tx) => {
      // Um processador por vez, em todos os processos. Só com `skip locked`, duas passadas ao mesmo tempo (troca
      // de versão, banco lento ao acordar) aplicavam o evento N+1 antes do N, e o N era descartado como antigo:
      // o estado final ficava certo, mas o aviso e o histórico daquele passo sumiam. A trava cai com a
      // transação; se a conexão morrer sem avisar, o banco a encerra em 60 s.
      const [turn] = await tx.query<{ mine: boolean }>(
        `select pg_try_advisory_xact_lock($1) as mine,
                set_config('idle_in_transaction_session_timeout', '60000', true)`,
        [EVENTS_LOCK],
      );
      if (!turn?.mine) return 'empty' as const;
      const [row] = await tx.query<{ id: number; payload: StripeEvent; attempts: number }>(
        `select id, payload, attempts from stripe_webhook_events
          where status in ('received', 'failed') and next_attempt_at <= $1
          order by event_created, id limit 1 for update skip locked`,
        [opts.now()],
      );
      if (!row) return 'empty' as const;
      // Savepoint: uma falha desfaz só os efeitos do evento, e o registro da falha ainda é gravado.
      await tx.exec('savepoint apply_event');
      try {
        const r = await applyEvent(tx, row.payload, opts);
        await tx.exec('release savepoint apply_event');
        await tx.query(
          `update stripe_webhook_events set status = $2, attempts = attempts + 1, processed_at = now(),
              last_error = null where id = $1`,
          [row.id, r],
        );
        return r;
      } catch (err) {
        await tx.exec('rollback to savepoint apply_event');
        const attempts = row.attempts + 1;
        const message = (err instanceof Error ? err.message : 'erro').slice(0, 500);
        const delayMs = Math.min(2 ** attempts * 30_000, 6 * 3_600_000);
        const dead = attempts >= maxAttempts;
        await tx.query(
          `update stripe_webhook_events set status = $2, attempts = $3, last_error = $4,
              next_attempt_at = $5 where id = $1`,
          [
            row.id,
            dead ? 'dead' : 'failed',
            attempts,
            message,
            new Date(opts.now().getTime() + delayMs),
          ],
        );
        if (dead) {
          await notifyAdmins(tx, opts.ctx, 'billing_admin_dead_letter', {
            reference: row.payload.id,
          });
        }
        return 'failed' as const;
      }
    });
    if (outcome === 'empty') break;
    result[outcome]++;
  }
  return result;
}

/** Carências vencidas: `grace` → `suspended` (job periódico; a Stripe não envia evento nesse momento). */
export async function expireGracePeriods(
  db: Db,
  now: Date = new Date(),
  ctx?: BillingContext,
): Promise<number> {
  return db.transaction(async (tx) => {
    const due = await tx.query<{ stripe_subscription_id: string }>(
      `update billing_subscriptions set access_status = 'suspended', updated_at = now()
        where access_status = 'grace' and grace_until <= $1
        returning stripe_subscription_id`,
      [now],
    );
    for (const s of due) {
      await tx.query(
        `insert into billing_subscription_history (stripe_subscription_id, from_stripe_status, to_stripe_status,
            from_access_status, to_access_status)
         select stripe_subscription_id, stripe_status, stripe_status, 'grace', 'suspended'
           from billing_subscriptions where stripe_subscription_id = $1`,
        [s.stripe_subscription_id],
      );
      await syncSubscriptionGrants(tx, s.stripe_subscription_id, 'grace_expired');
      await notifySubscription(
        tx,
        { graceDays: 0, now: () => now, ctx },
        s.stripe_subscription_id,
        null,
        'billing_access_suspended',
      );
    }
    return due.length;
  });
}

/** Dia da carência em que sai o lembrete (receita "Pagamento Falhou": e-mail do 3º dia). */
export const GRACE_REMINDER_DAY = 3;
const DAY_MS = 86_400_000;

/**
 * Régua de cobrança durante a carência (paridade com a receita "Pagamento Falhou (Grace Period)" do
 * WordPress, que reenviava e-mails enquanto `subscription_status` seguia `overdue`):
 * - dia 0: `billing_payment_failed` (no evento da Stripe);
 * - dia 3: `billing_payment_reminder`;
 * - véspera do fim da carência: `billing_access_final_notice`;
 * - fim da carência: `expireGracePeriods` suspende e manda `billing_access_suspended`.
 * Só roda para quem continua em carência (pagou → saiu de `grace` → nada é enviado). Cada aviso sai uma vez
 * por episódio de inadimplência (chave com o início do episódio).
 */
export async function sendGraceReminders(
  db: Db,
  now: Date = new Date(),
  ctx?: BillingContext,
): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string; past_due_since: string; grace_until: string }>(
      `select stripe_subscription_id as id, past_due_since, grace_until from billing_subscriptions
        where access_status = 'grace' and past_due_since is not null and grace_until is not null
          and grace_until > $1`,
      [now],
    );
    const opts: ApplyOptions = { graceDays: 0, now: () => now, ctx };
    let sent = 0;
    for (const r of rows) {
      const since = new Date(r.past_due_since);
      const until = new Date(r.grace_until);
      const episode = String(Math.floor(since.getTime() / 1000));
      const reminderKey = `grace_reminder:${episode}`;
      const finalAt = until.getTime() - DAY_MS;
      const reminderAt = since.getTime() + GRACE_REMINDER_DAY * DAY_MS;
      const graceUntil = (l: Locale) => ({ graceUntil: formatDate(until, l) });
      if (now.getTime() >= finalAt && finalAt > since.getTime()) {
        // Último aviso substitui o lembrete se os dois venceram juntos (job atrasado): nunca dois e-mails.
        await markOnce(tx, r.id, reminderKey);
        if (
          await notifySubscription(
            tx,
            opts,
            r.id,
            `grace_final:${episode}`,
            'billing_access_final_notice',
            graceUntil,
          )
        )
          sent++;
      } else if (now.getTime() >= reminderAt) {
        if (
          await notifySubscription(
            tx,
            opts,
            r.id,
            reminderKey,
            'billing_payment_reminder',
            graceUntil,
          )
        )
          sent++;
      }
    }
    return sent;
  });
}
