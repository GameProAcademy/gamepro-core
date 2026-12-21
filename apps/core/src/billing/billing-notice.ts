/**
 * Aviso de cobrança enviado às plataformas no `entitlements.update` (popup global da Missão 3.0).
 * Sai do estado registrado no Core; a plataforma não interpreta a assinatura sozinha.
 */
import type { Db } from '../db/db.js';

export type BillingNoticeKind = 'payment_declined' | 'grace' | 'past_due' | 'dispute';

export interface BillingNotice {
  kind: BillingNoticeKind;
  /** Fim da carência, quando houver (ISO). */
  grace_until: string | null;
  subscription: string;
}

/**
 * O problema de cobrança que exige ação da pessoa, a partir do estado registrado no Core (nunca inventado).
 * Ordem: disputa que suspende > pagamento pendente após a carência > recusa durante a carência > carência.
 * Assinaturas excluídas pelo dono e assinaturas encerradas não geram aviso.
 */
export async function billingNotice(db: Db, userId: string): Promise<BillingNotice | null> {
  const rows = await db.query<{
    id: string;
    stripe_status: string;
    access_status: string;
    dispute_hold: boolean;
    grace_until: string | null;
    last_payment_issue: string | null;
  }>(
    `select s.stripe_subscription_id as id, s.stripe_status, s.access_status, s.dispute_hold,
            s.grace_until, s.last_payment_issue
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where c.user_id = $1 and c.link_status = 'linked'
        and s.access_status in ('active', 'grace', 'suspended')
        and not exists (select 1 from billing_migration_exclusions x where x.stripe_subscription_id = s.stripe_subscription_id)
      order by s.updated_at desc`,
    [userId],
  );
  // Quem tem uma assinatura em dia não recebe aviso por outra (ex.: assinou de novo).
  if (rows.some((r) => r.access_status === 'active' && !r.dispute_hold)) return null;
  const pick = (k: BillingNoticeKind, r: (typeof rows)[number]): BillingNotice => ({
    kind: k,
    grace_until: r.grace_until ? new Date(r.grace_until).toISOString() : null,
    subscription: r.id,
  });
  const dispute = rows.find((r) => r.dispute_hold);
  if (dispute) return pick('dispute', dispute);
  const suspended = rows.find((r) => r.access_status === 'suspended');
  if (suspended) return pick('past_due', suspended);
  const grace = rows.find((r) => r.access_status === 'grace');
  if (grace)
    return pick(
      grace.last_payment_issue === 'payment_failed' ? 'payment_declined' : 'grace',
      grace,
    );
  return null;
}

export interface SubscriptionSummary {
  plan: string;
  /** Situação de acesso decidida no Core. */
  status: 'active' | 'grace' | 'suspended';
  stripe_status: string;
  amount: number | null;
  currency: string | null;
  interval: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  /** Últimas cobranças (data, valor, situação). Sem links nem dados de cartão. */
  invoices: { date: string; amount: number; currency: string; status: string }[];
}

/**
 * Resumo da assinatura vigente para o card "Seu Passe" das plataformas. Vem só do Core (nenhuma
 * plataforma consulta a Stripe). Assinaturas excluídas pelo dono ou encerradas não aparecem.
 */
export async function subscriptionSummary(
  db: Db,
  userId: string,
): Promise<SubscriptionSummary | null> {
  const [s] = await db.query<{
    id: string;
    stripe_status: string;
    access_status: 'active' | 'grace' | 'suspended';
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    plan: string | null;
    amount: string | null;
    currency: string | null;
    interval: string | null;
  }>(
    `select s.stripe_subscription_id as id, s.stripe_status, s.access_status, s.current_period_end,
            s.cancel_at_period_end,
            (select p.name from billing_subscription_items i
               join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
               join gamepro_plans p on p.id = pp.plan_id
              where i.stripe_subscription_id = s.stripe_subscription_id limit 1) as plan,
            (select i.unit_amount::text from billing_subscription_items i
              where i.stripe_subscription_id = s.stripe_subscription_id limit 1) as amount,
            (select coalesce(i.currency, s.currency) from billing_subscription_items i
              where i.stripe_subscription_id = s.stripe_subscription_id limit 1) as currency,
            (select i.recurring_interval from billing_subscription_items i
              where i.stripe_subscription_id = s.stripe_subscription_id limit 1) as interval
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where c.user_id = $1 and c.link_status = 'linked'
        and s.access_status in ('active', 'grace', 'suspended')
        and not exists (select 1 from billing_migration_exclusions x where x.stripe_subscription_id = s.stripe_subscription_id)
      order by (s.access_status = 'active') desc, s.updated_at desc limit 1`,
    [userId],
  );
  if (!s) return null;
  const invoices = await db.query<{
    created_at: string;
    amount_paid: string;
    amount_due: string;
    currency: string;
    status: string;
  }>(
    `select created_at, amount_paid::text, amount_due::text, currency, status from billing_invoices
      where stripe_subscription_id = $1 and status in ('paid', 'open', 'uncollectible')
      order by created_at desc limit 6`,
    [s.id],
  );
  return {
    plan: s.plan ?? 'Passe GamePro',
    status: s.access_status,
    stripe_status: s.stripe_status,
    amount: s.amount === null ? null : Number(s.amount),
    currency: s.currency,
    interval: s.interval,
    current_period_end: s.current_period_end ? new Date(s.current_period_end).toISOString() : null,
    cancel_at_period_end: s.cancel_at_period_end,
    invoices: invoices.map((i) => ({
      date: new Date(i.created_at).toISOString(),
      amount: Number(i.status === 'paid' ? i.amount_paid : i.amount_due),
      currency: i.currency,
      status: i.status,
    })),
  };
}
