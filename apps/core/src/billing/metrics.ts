import type { Db } from '../db/db.js';

export interface CurrencyMetrics {
  currency: string;
  activeSubscriptions: number;
  graceSubscriptions: number;
  suspendedSubscriptions: number;
  /** Receita recorrente mensal normalizada (anual / 12), em unidade mínima da moeda. Teste grátis não conta. */
  mrr: number;
  new30d: number;
  ended30d: number;
  /** Cancelamentos ÷ (ativas + cancelamentos) nos últimos 30 dias, 0–1. */
  churn30d: number;
  revenue30d: number;
  refunds30d: number;
}

export interface Metrics {
  livemode: boolean;
  byCurrency: CurrencyMetrics[];
  openDisputes: number;
  deadEvents: number;
  pendingLinks: number;
  lastReconciliation: { at: string; status: string; drift: number } | null;
}

export async function billingMetrics(db: Db, livemode: boolean): Promise<Metrics> {
  const rows = await db.query<{
    currency: string;
    active: string;
    grace: string;
    suspended: string;
    mrr: string | null;
    new30d: string;
    ended30d: string;
  }>(
    `with subs as (
       select s.*, coalesce(s.currency, (select pr.currency from billing_subscription_items i
              join billing_prices pr using (stripe_price_id) where i.stripe_subscription_id = s.stripe_subscription_id limit 1)) as cur
         from billing_subscriptions s where s.livemode = $1
     )
     select coalesce(cur, 'n/a') as currency,
            count(*) filter (where access_status = 'active' and not dispute_hold) as active,
            count(*) filter (where access_status = 'grace') as grace,
            count(*) filter (where access_status = 'suspended' or dispute_hold) as suspended,
            sum((select sum(case pr.recurring_interval when 'year' then pr.unit_amount / 12.0
                                                      when 'week' then pr.unit_amount * 52 / 12.0
                                                      when 'day' then pr.unit_amount * 365 / 12.0
                                                      else pr.unit_amount end * i.quantity
                                 / coalesce(pr.recurring_interval_count, 1))
                   from billing_subscription_items i join billing_prices pr using (stripe_price_id)
                  where i.stripe_subscription_id = subs.stripe_subscription_id))
              filter (where access_status in ('active', 'grace') and stripe_status <> 'trialing') as mrr,
            count(*) filter (where created_at > now() - interval '30 days') as new30d,
            count(*) filter (where access_status = 'ended' and updated_at > now() - interval '30 days') as ended30d
       from subs group by 1 order by 1`,
    [livemode],
  );
  const money = await db.query<{
    currency: string;
    revenue: string | null;
    refunds: string | null;
  }>(
    `select currency, sum(revenue) as revenue, sum(refunds) as refunds from (
       select currency, amount_paid as revenue, 0 as refunds from billing_invoices
        where livemode = $1 and status = 'paid' and updated_at > now() - interval '30 days'
       union all
       select currency, 0, amount from billing_refunds
        where livemode = $1 and status = 'succeeded' and created_at > now() - interval '30 days'
     ) x group by currency`,
    [livemode],
  );
  const moneyBy = new Map(money.map((m) => [m.currency, m]));
  const byCurrency: CurrencyMetrics[] = rows.map((r) => {
    const active = Number(r.active);
    const ended = Number(r.ended30d);
    const m = moneyBy.get(r.currency);
    return {
      currency: r.currency,
      activeSubscriptions: active,
      graceSubscriptions: Number(r.grace),
      suspendedSubscriptions: Number(r.suspended),
      mrr: Math.round(Number(r.mrr ?? 0)),
      new30d: Number(r.new30d),
      ended30d: ended,
      churn30d: active + ended > 0 ? ended / (active + ended) : 0,
      revenue30d: Number(m?.revenue ?? 0),
      refunds30d: Number(m?.refunds ?? 0),
    };
  });
  for (const [currency, m] of moneyBy) {
    if (byCurrency.some((c) => c.currency === currency)) continue;
    byCurrency.push({
      currency,
      activeSubscriptions: 0,
      graceSubscriptions: 0,
      suspendedSubscriptions: 0,
      mrr: 0,
      new30d: 0,
      ended30d: 0,
      churn30d: 0,
      revenue30d: Number(m.revenue ?? 0),
      refunds30d: Number(m.refunds ?? 0),
    });
  }
  const [counts] = await db.query<{ disputes: string; dead: string; pending: string }>(
    `select (select count(*) from billing_disputes where livemode = $1
               and status in ('warning_needs_response','warning_under_review','needs_response','under_review')) as disputes,
            (select count(*) from stripe_webhook_events where livemode = $1 and status = 'dead') as dead,
            (select count(*) from billing_customers where livemode = $1 and link_status in ('pending','conflict')) as pending`,
    [livemode],
  );
  const [rec] = await db.query<{
    finished_at: string | null;
    started_at: string;
    status: string;
    drift: number;
  }>(
    `select started_at, finished_at, status, drift from billing_reconciliation_runs
      where livemode = $1 order by id desc limit 1`,
    [livemode],
  );
  return {
    livemode,
    byCurrency,
    openDisputes: Number(counts?.disputes ?? 0),
    deadEvents: Number(counts?.dead ?? 0),
    pendingLinks: Number(counts?.pending ?? 0),
    lastReconciliation: rec
      ? {
          at: new Date(rec.finished_at ?? rec.started_at).toISOString(),
          status: rec.status,
          drift: rec.drift,
        }
      : null,
  };
}

/** CSV seguro contra injeção de fórmula (prefixo ' em células que começam com = + - @). */
export function toCsv(
  header: string[],
  rows: (string | number | boolean | null | undefined)[][],
): string {
  const cell = (v: string | number | boolean | null | undefined) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
