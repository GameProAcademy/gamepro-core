/**
 * Quem abre os bônus e desde quando.
 *
 * Direito: `academy:bonus_content` (Passe anual vigente ou conta admin). Prazo (dono, 02/01/2027): um bônus com
 * `waitDays` só abre esses dias depois do primeiro pagamento confirmado do Passe. Com os 7 dias grátis, são 14 dias
 * desde a assinatura. Fatura de R$ 0,00 (início do período grátis) não conta como pagamento.
 */
import { effectiveEntitlements } from '../billing/entitlements.js';
import { getPaymentMode } from '../billing/payment-mode.js';
import type { Db } from '../db/db.js';
import type { Bonus } from './content.js';

export interface BonusAccess {
  /** Tem o direito do anual. */
  unlocked: boolean;
  /** Sem espera: conta admin, liberação manual ou Pagamento Global desligado. */
  noWait: boolean;
  /** Primeiro pagamento confirmado. */
  paidAt: Date | null;
  /** Ainda no período grátis: quando a primeira cobrança está marcada. */
  chargeAt: Date | null;
}

/**
 * Primeiro pagamento confirmado de cada pessoa com o direito pela assinatura, e a primeira cobrança de quem está no
 * período grátis. Assinatura importada não tem a fatura de início no Core: já era paga, e vale a data da importação.
 */
export const BONUS_PAID = `
  select g.user_id,
         min(least(
           (select to_timestamp(min(i.last_event_created)) from billing_invoices i
             where i.stripe_subscription_id = s.stripe_subscription_id
               and i.status = 'paid' and i.amount_paid > 0),
           case when s.origin <> 'core' and s.stripe_status <> 'trialing' and not exists (
                  select 1 from billing_invoices i where i.stripe_subscription_id = s.stripe_subscription_id
                     and i.billing_reason = 'subscription_create')
                then s.created_at end)) as paid_at,
         min(s.current_period_end) filter (where s.stripe_status = 'trialing') as charge_at
    from entitlement_grants g
    join billing_subscriptions s on s.stripe_subscription_id = g.source_id
   where g.app_key = 'academy' and g.entitlement_key = 'bonus_content'
     and g.source_type = 'subscription' and g.status in ('active', 'grace') and g.starts_at <= now()
   group by g.user_id`;

export async function bonusAccess(db: Db, userId: string): Promise<BonusAccess> {
  const none = { paidAt: null, chargeAt: null };
  if ((await getPaymentMode(db)) === 'free') return { unlocked: true, noWait: true, ...none };
  const right = (await effectiveEntitlements(db, userId, 'academy')).find(
    (x) => x.entitlement === 'bonus_content',
  );
  if (!right) return { unlocked: false, noWait: false, ...none };
  if (right.sources.some((s) => s !== 'subscription'))
    return { unlocked: true, noWait: true, ...none };
  const [r] = await db.query<{ paid_at: string | null; charge_at: string | null }>(
    `select paid_at, charge_at from (${BONUS_PAID}) p where user_id = $1`,
    [userId],
  );
  return {
    unlocked: true,
    noWait: false,
    paidAt: r?.paid_at ? new Date(r.paid_at) : null,
    chargeAt: r?.charge_at ? new Date(r.charge_at) : null,
  };
}

/** Situação de um bônus para a pessoa; `at` é a data (ou a previsão) em que ele abre, quando conhecida. */
export function bonusState(
  b: Pick<Bonus, 'waitDays'>,
  a: BonusAccess,
  now = new Date(),
): { state: 'locked' | 'waiting' | 'open'; at: Date | null } {
  if (!a.unlocked) return { state: 'locked', at: null };
  const wait = b.waitDays ?? 0;
  if (a.noWait || wait === 0) return { state: 'open', at: null };
  const from = a.paidAt ?? a.chargeAt;
  const at = from ? new Date(from.getTime() + wait * 86_400_000) : null;
  return { state: a.paidAt && at && at <= now ? 'open' : 'waiting', at };
}
