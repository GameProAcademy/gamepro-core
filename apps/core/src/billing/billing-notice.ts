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
