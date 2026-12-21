import type { Db } from '../db/db.js';
import { detectReconcileReviews } from './reviews.js';
import { applySubscription, localeFromStripe, subscriptionSchema } from './processor.js';
import { listAll, type StripeApi } from './stripe-api.js';
import { normalizeEmail } from '../identity/users.js';
import { normalizeCountry } from './country-locale.js';
import { disputeBlocksNow, fetchDisputes } from './disputes-sync.js';
import { syncSubscriptionGrants } from './entitlements.js';

export interface ReconcileResult {
  runId: number;
  checked: number;
  drift: number;
  details: { subscription: string; field: string; local: string | null; stripe: string }[];
}

/**
 * Reconciliação: lê todas as assinaturas na Stripe (fonte da verdade financeira) e corrige o espelho local
 * quando diverge (status, fim de período, cancelamento, itens) ou quando falta. Aplica pelo mesmo caminho dos
 * webhooks, com evento sintético `reconcile_*` (não notifica ninguém). Nunca escreve na Stripe.
 */
export async function reconcileSubscriptions(
  db: Db,
  api: StripeApi,
  opts: { graceDays: number; now?: () => Date },
): Promise<ReconcileResult> {
  const now = opts.now ?? (() => new Date());
  const [run] = await db.query<{ id: number }>(
    `insert into billing_reconciliation_runs (livemode) values ($1) returning id`,
    [api.livemode],
  );
  const runId = Number(run?.id ?? 0);
  const details: ReconcileResult['details'] = [];
  let checked = 0;
  try {
    // O cartão padrão vem expandido só para comparar a impressão (duplicidade); sem permissão, segue sem ele.
    const remote = await listAll(api, '/v1/subscriptions', {
      status: 'all',
      expand: ['data.default_payment_method'],
    }).catch(() => listAll(api, '/v1/subscriptions', { status: 'all' }));
    for (const raw of remote) {
      const sub = subscriptionSchema.parse(raw);
      checked++;
      const [local] = await db.query<{
        stripe_status: string;
        cancel_at_period_end: boolean;
        current_period_end: string | null;
        items: string | null;
      }>(
        `select stripe_status, cancel_at_period_end, current_period_end,
                (select string_agg(stripe_price_id, ',' order by stripe_price_id) from billing_subscription_items i
                  where i.stripe_subscription_id = s.stripe_subscription_id) as items
           from billing_subscriptions s where stripe_subscription_id = $1`,
        [sub.id],
      );
      const periodEnds = sub.items.data
        .map((i) => i.current_period_end)
        .filter((v): v is number => typeof v === 'number');
      const periodEnd =
        sub.current_period_end ?? (periodEnds.length ? Math.max(...periodEnds) : null);
      const remoteItems = sub.items.data
        .map((i) => i.price.id)
        .sort()
        .join(',');
      const diffs: ReconcileResult['details'] = [];
      if (!local)
        diffs.push({ subscription: sub.id, field: 'missing', local: null, stripe: sub.status });
      else {
        if (local.stripe_status !== sub.status)
          diffs.push({
            subscription: sub.id,
            field: 'status',
            local: local.stripe_status,
            stripe: sub.status,
          });
        if (local.cancel_at_period_end !== sub.cancel_at_period_end)
          diffs.push({
            subscription: sub.id,
            field: 'cancel_at_period_end',
            local: String(local.cancel_at_period_end),
            stripe: String(sub.cancel_at_period_end),
          });
        const localEnd = local.current_period_end
          ? Math.floor(new Date(local.current_period_end).getTime() / 1000)
          : null;
        if (localEnd !== periodEnd)
          diffs.push({
            subscription: sub.id,
            field: 'current_period_end',
            local: localEnd === null ? null : String(localEnd),
            stripe: String(periodEnd),
          });
        if ((local.items ?? '') !== remoteItems)
          diffs.push({
            subscription: sub.id,
            field: 'items',
            local: local.items,
            stripe: remoteItems,
          });
      }
      if (!diffs.length) continue;
      details.push(...diffs);
      const created = Math.floor(now().getTime() / 1000);
      await db.transaction((tx) =>
        applySubscription(
          tx,
          { id: `reconcile_${runId}`, type: 'reconcile', livemode: api.livemode, created },
          raw,
          { graceDays: opts.graceDays, now },
        ),
      );
    }
    // Dados do cliente que o espelho ainda não tem (e-mail, país, idioma). Só preenche vazios: o evento
    // `customer.updated` continua sendo a fonte das mudanças. Nunca vincula conta.
    const customers = await listAll(api, '/v1/customers');
    for (const raw of customers) {
      const c = raw as {
        id?: unknown;
        email?: unknown;
        address?: { country?: unknown } | null;
        preferred_locales?: unknown;
      };
      if (typeof c.id !== 'string') continue;
      const email = typeof c.email === 'string' && c.email.trim() ? normalizeEmail(c.email) : null;
      const country = normalizeCountry(
        typeof c.address?.country === 'string' ? c.address.country : null,
      );
      const locale = localeFromStripe(
        Array.isArray(c.preferred_locales)
          ? c.preferred_locales.filter((v): v is string => typeof v === 'string')
          : null,
      );
      await db.query(
        `update billing_customers set email_normalized = coalesce(email_normalized, $2),
            country = coalesce(country, $3), preferred_locale = coalesce(preferred_locale, $4), updated_at = now()
          where stripe_customer_id = $1 and livemode = $5
            and (email_normalized is null or country is null or preferred_locale is null)`,
        [c.id, email, country ?? null, locale, api.livemode],
      );
    }
    // Disputas (inclusive as anteriores ao webhook do Core): espelho + retenção do acesso quando a disputa
    // aberta ou perdida cobre o período atual. Nunca libera sozinha (liberar é decisão do Admin).
    const nowS = Math.floor(now().getTime() / 1000);
    for (const d of await fetchDisputes(api, db)) {
      if (!d.subscription) continue;
      const raw = d.raw as { currency?: unknown; amount?: unknown; reason?: unknown };
      await db.transaction(async (tx) => {
        const [sub] = await tx.query<{ dispute_hold: boolean }>(
          'select dispute_hold from billing_subscriptions where stripe_subscription_id = $1',
          [d.subscription],
        );
        if (!sub) return;
        await tx.query(
          `insert into billing_disputes (stripe_dispute_id, stripe_charge_id, livemode, status, currency, amount, reason,
              stripe_payment_intent_id, stripe_subscription_id)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           on conflict (stripe_dispute_id) do update set status = excluded.status,
              stripe_subscription_id = coalesce(billing_disputes.stripe_subscription_id, excluded.stripe_subscription_id),
              updated_at = now()`,
          [
            d.id,
            d.charge,
            api.livemode,
            d.status,
            typeof raw.currency === 'string' ? raw.currency : 'xxx',
            typeof raw.amount === 'number' ? raw.amount : 0,
            typeof raw.reason === 'string' ? raw.reason : null,
            d.paymentIntent,
            d.subscription,
          ],
        );
        if (!disputeBlocksNow(d, nowS) || sub.dispute_hold) return;
        await tx.query(
          `update billing_subscriptions set dispute_hold = true, updated_at = now() where stripe_subscription_id = $1`,
          [d.subscription],
        );
        await syncSubscriptionGrants(
          tx,
          d.subscription ?? '',
          `reconcile_dispute:${d.id}:${d.status}`,
        );
        details.push({
          subscription: d.subscription ?? '',
          field: 'dispute_hold',
          local: 'false',
          stripe: d.status,
        });
      });
    }
    // Fila de revisão do Admin (duplicidades, vínculos pendentes, webhooks mortos). Nunca age na Stripe.
    await detectReconcileReviews(db, api.livemode, remote, customers);
    const drift = new Set(details.map((d) => d.subscription)).size;
    await db.query(
      `update billing_reconciliation_runs set finished_at = now(), status = 'succeeded', checked = $2, drift = $3,
          details = $4 where id = $1`,
      [runId, checked, drift, { diffs: details.slice(0, 500) }],
    );
    return { runId, checked, drift, details };
  } catch (err) {
    await db.query(
      `update billing_reconciliation_runs set finished_at = now(), status = 'failed', checked = $2,
          details = $3 where id = $1`,
      [runId, checked, { error: (err instanceof Error ? err.message : 'erro').slice(0, 300) }],
    );
    throw err;
  }
}
