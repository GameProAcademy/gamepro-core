import { z } from 'zod';
import type { Db } from '../db/db.js';
import { audit } from '../lib/audit.js';
import { syncSubscriptionGrants } from './entitlements.js';
import type { StripeEvent } from './events.js';
import { deriveState, STRIPE_SUBSCRIPTION_STATUSES, type AccessStatus } from './states.js';

export interface ProcessorOptions {
  graceDays: number;
  now?: () => Date;
  /** Máximo de tentativas antes do dead-letter. */
  maxAttempts?: number;
}

const idOf = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9]+$`));
const ref = (prefix: string) =>
  z.union([idOf(prefix), z.object({ id: idOf(prefix) }).transform((o) => o.id)]);

const subscriptionSchema = z.object({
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
  metadata: z.record(z.string(), z.string()).optional().default({}),
  items: z.object({
    data: z.array(
      z.object({
        price: z.object({ id: idOf('price'), product: ref('prod') }),
        quantity: z.number().int().positive().optional().default(1),
        current_period_end: z.number().int().nullable().optional(),
      }),
    ),
  }),
});

const checkoutSchema = z.object({
  id: z.string().regex(/^cs_[A-Za-z0-9_]+$/),
  mode: z.string(),
  customer: ref('cus').nullable().optional(),
  subscription: ref('sub').nullable().optional(),
  client_reference_id: z.string().nullable().optional(),
  customer_details: z.object({ email: z.string().nullable().optional() }).nullable().optional(),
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
});

const refundSchema = z.object({
  id: z.string().regex(/^(re|pyr)_[A-Za-z0-9]+$/),
  charge: ref('ch').nullable().optional(),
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
  id: idOf('dp'),
  charge: ref('ch').nullable().optional(),
  status: z.string(),
  currency: z.string().regex(/^[a-z]{3}$/),
  amount: z.number().int(),
  reason: z.string().nullable().optional(),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Garante a linha do cliente (sem vínculo por padrão). */
async function ensureCustomer(tx: Db, stripeCustomerId: string, livemode: boolean) {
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

async function applySubscription(
  tx: Db,
  event: StripeEvent,
  raw: unknown,
  opts: Required<Omit<ProcessorOptions, 'maxAttempts'>>,
): Promise<'applied' | 'stale'> {
  const sub = subscriptionSchema.parse(raw);
  const customer = await ensureCustomer(tx, sub.customer, event.livemode);
  const [prev] = await tx.query<{
    stripe_status: string;
    access_status: AccessStatus;
    past_due_since: string | null;
    last_event_created: string;
  }>(
    `select stripe_status, access_status, past_due_since, last_event_created
       from billing_subscriptions where stripe_subscription_id = $1 for update`,
    [sub.id],
  );
  // Fora de ordem: um evento mais antigo que o último aplicado não sobrescreve o estado.
  if (prev && Number(prev.last_event_created) > event.created) return 'stale';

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
  const origin = sub.metadata.gamepro_origin === 'core' ? 'core' : 'stripe';

  await tx.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status,
        financial_status, access_status, currency, current_period_end, cancel_at_period_end, canceled_at,
        past_due_since, grace_until, last_event_created, origin)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     on conflict (stripe_subscription_id) do update set
        customer_id = excluded.customer_id, stripe_status = excluded.stripe_status,
        financial_status = excluded.financial_status, access_status = excluded.access_status,
        currency = excluded.currency, current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end, canceled_at = excluded.canceled_at,
        past_due_since = excluded.past_due_since, grace_until = excluded.grace_until,
        last_event_created = excluded.last_event_created, updated_at = now()`,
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
      origin,
    ],
  );
  await tx.query('delete from billing_subscription_items where stripe_subscription_id = $1', [
    sub.id,
  ]);
  for (const item of sub.items.data) {
    await tx.query(
      `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id, quantity)
       values ($1, $2, $3, $4)
       on conflict (stripe_subscription_id, stripe_price_id) do update set quantity = excluded.quantity`,
      [sub.id, item.price.id, item.price.product, item.quantity],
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
  return 'applied';
}

/** Checkout concluído: vincula o cliente ao GamePro ID que iniciou o checkout (client_reference_id). */
async function applyCheckout(tx: Db, event: StripeEvent, raw: unknown): Promise<void> {
  const cs = checkoutSchema.parse(raw);
  if (!cs.customer) return;
  const customer = await ensureCustomer(tx, cs.customer, event.livemode);
  const email = cs.customer_details?.email?.trim().toLowerCase() ?? null;
  if (email) {
    await tx.query(
      `update billing_customers set email_normalized = $2, updated_at = now() where id = $1`,
      [customer.id, email],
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
  if (user && (customer.user_id === null || customer.user_id === user.id)) status = 'linked';
  else if (user) status = 'conflict';
  else status = customer.link_status === 'linked' ? 'linked' : 'pending';

  if (status !== customer.link_status || (status === 'linked' && customer.user_id === null)) {
    // Conflito não desfaz o vínculo existente: só registra para revisão do Admin.
    if (status !== 'conflict') {
      await tx.query(
        `update billing_customers set link_status = $2, user_id = $3, updated_at = now() where id = $1`,
        [customer.id, status, status === 'linked' ? (customer.user_id ?? user?.id ?? null) : null],
      );
    }
    await tx.query(
      `insert into billing_customer_links (customer_id, user_id, method, status, reason)
       values ($1, $2, 'checkout', $3, $4)`,
      [
        customer.id,
        status === 'conflict' ? (user?.id ?? null) : (user?.id ?? customer.user_id),
        status,
        status === 'conflict'
          ? 'cliente Stripe já vinculado a outro GamePro ID'
          : status === 'pending'
            ? 'checkout sem GamePro ID: vínculo exige confirmação (sem tomada de conta por e-mail)'
            : `checkout ${cs.id}`,
      ],
    );
    await audit(tx, {
      actorType: 'system',
      action: 'billing.customer.link',
      targetType: 'billing_customer',
      targetId: customer.id,
      outcome: status === 'conflict' ? 'denied' : 'success',
      metadata: { status, event: event.id },
    });
  }
  // Grants dependem do vínculo: reavalia as assinaturas deste cliente.
  const subs = await tx.query<{ stripe_subscription_id: string }>(
    'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
    [customer.id],
  );
  for (const s of subs) {
    await syncSubscriptionGrants(tx, s.stripe_subscription_id, `stripe:${event.type}:${event.id}`);
  }
}

async function applyInvoice(tx: Db, event: StripeEvent, raw: unknown): Promise<void> {
  const inv = invoiceSchema.parse(raw);
  const customer = await ensureCustomer(tx, inv.customer, event.livemode);
  await tx.query(
    `insert into billing_invoices (stripe_invoice_id, customer_id, stripe_subscription_id, livemode, status,
        currency, amount_due, amount_paid, billing_reason, last_event_created)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (stripe_invoice_id) do update set
        status = excluded.status, amount_due = excluded.amount_due, amount_paid = excluded.amount_paid,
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
    ],
  );
}

async function upsertRefund(tx: Db, livemode: boolean, r: z.infer<typeof refundSchema>) {
  await tx.query(
    `insert into billing_refunds (stripe_refund_id, stripe_charge_id, livemode, status, currency, amount, reason)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (stripe_refund_id) do update set status = excluded.status, updated_at = now()`,
    [
      r.id,
      r.charge ?? null,
      livemode,
      r.status ?? 'unknown',
      r.currency,
      r.amount,
      r.reason ?? null,
    ],
  );
}

async function applyDispute(tx: Db, event: StripeEvent, raw: unknown): Promise<void> {
  const d = disputeSchema.parse(raw);
  await tx.query(
    `insert into billing_disputes (stripe_dispute_id, stripe_charge_id, livemode, status, currency, amount, reason)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (stripe_dispute_id) do update set status = excluded.status, updated_at = now()`,
    [d.id, d.charge ?? null, event.livemode, d.status, d.currency, d.amount, d.reason ?? null],
  );
  // Política de acesso em disputa ainda não decidida pelo dono: registra e audita, não altera acesso.
  await audit(tx, {
    actorType: 'system',
    action: 'billing.dispute',
    targetType: 'billing_dispute',
    targetId: d.id,
    outcome: 'success',
    metadata: { status: d.status, event: event.id },
  });
}

/** Aplica um evento. Retorna `ignored` para tipos que o Core não trata. */
export async function applyEvent(
  tx: Db,
  event: StripeEvent,
  opts: Required<Omit<ProcessorOptions, 'maxAttempts'>>,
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
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await applyCheckout(tx, event, obj);
      return 'processed';
    case 'invoice.created':
    case 'invoice.finalized':
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
    case 'invoice.payment_failed':
    case 'invoice.voided':
    case 'invoice.marked_uncollectible':
      await applyInvoice(tx, event, obj);
      return 'processed';
    case 'charge.refunded': {
      const ch = chargeSchema.parse(obj);
      for (const r of ch.refunds?.data ?? []) await upsertRefund(tx, event.livemode, r);
      return 'processed';
    }
    case 'refund.created':
    case 'refund.updated':
    case 'charge.refund.updated':
      await upsertRefund(tx, event.livemode, refundSchema.parse(obj));
      return 'processed';
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed':
      await applyDispute(tx, event, obj);
      return 'processed';
    default:
      return 'ignored';
  }
}

/**
 * Processa eventos pendentes, um por transação. Falha → retentativa com backoff exponencial;
 * após `maxAttempts`, `dead` (dead-letter, reprocessável pelo Admin). Nunca perde o evento bruto.
 */
export async function processPendingEvents(
  db: Db,
  options: ProcessorOptions,
  limit = 50,
): Promise<{ processed: number; ignored: number; failed: number }> {
  const opts = { graceDays: options.graceDays, now: options.now ?? (() => new Date()) };
  const maxAttempts = options.maxAttempts ?? 8;
  const result = { processed: 0, ignored: 0, failed: 0 };
  for (let i = 0; i < limit; i++) {
    const outcome = await db.transaction(async (tx) => {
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
        await tx.query(
          `update stripe_webhook_events set status = $2, attempts = $3, last_error = $4,
              next_attempt_at = $5 where id = $1`,
          [
            row.id,
            attempts >= maxAttempts ? 'dead' : 'failed',
            attempts,
            message,
            new Date(opts.now().getTime() + delayMs),
          ],
        );
        return 'failed' as const;
      }
    });
    if (outcome === 'empty') break;
    result[outcome]++;
  }
  return result;
}

/** Carências vencidas: `grace` → `suspended` (job periódico; a Stripe não envia evento nesse momento). */
export async function expireGracePeriods(db: Db, now: Date = new Date()): Promise<number> {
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
    }
    return due.length;
  });
}
