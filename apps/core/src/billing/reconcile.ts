import type { Db } from '../db/db.js';
import { applySubscription, subscriptionSchema } from './processor.js';
import { listAll, type StripeApi } from './stripe-api.js';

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
    const remote = await listAll(api, '/v1/subscriptions', { status: 'all' });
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
