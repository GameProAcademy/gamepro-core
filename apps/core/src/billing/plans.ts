/**
 * Catálogo interno de planos GamePro (missão Global Billing & Identity, lacunas G2 e G3).
 * O plano é do GamePro; os preços da Stripe só se ligam a ele. Mudar as plataformas de um plano recalcula
 * os direitos de todas as assinaturas com preço desse plano, na mesma transação, e não toca na Stripe.
 */
import type { Db } from '../db/db.js';
import { syncSubscriptionGrants } from './entitlements.js';

export type PlanStatus = 'draft' | 'active' | 'inactive';
export const ALL_ACCESS = 'all_access';

export interface PlanSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: PlanStatus;
  stripe_product_id: string | null;
  prices: number;
  subscribers: number;
}

export async function listPlans(db: Db, livemode: boolean): Promise<PlanSummary[]> {
  const rows = await db.query<PlanSummary & { prices: string; subscribers: string }>(
    `select pl.id, pl.slug, pl.name, pl.description, pl.status, pl.stripe_product_id,
            (select count(*) from gamepro_plan_prices pp where pp.plan_id = pl.id and pp.livemode = $1) as prices,
            (select count(distinct s.stripe_subscription_id)
               from billing_subscriptions s
               join billing_subscription_items i on i.stripe_subscription_id = s.stripe_subscription_id
               join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
              where pp.plan_id = pl.id and s.livemode = $1 and s.access_status in ('active', 'grace')) as subscribers
       from gamepro_plans pl order by pl.created_at`,
    [livemode],
  );
  return rows.map((r) => ({ ...r, prices: Number(r.prices), subscribers: Number(r.subscribers) }));
}

export interface PlanBenefit {
  id: string;
  app_key: string;
  entitlement_key: string;
  recurring_interval: string | null;
  active: boolean;
}

export async function planBenefits(db: Db, planId: string): Promise<PlanBenefit[]> {
  return db.query<PlanBenefit>(
    `select id, app_key, entitlement_key, recurring_interval, active from gamepro_plan_entitlements
      where plan_id = $1 order by app_key, entitlement_key, recurring_interval nulls first`,
    [planId],
  );
}

async function history(
  tx: Db,
  planId: string,
  actor: string | null,
  action: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await tx.query(
    `insert into gamepro_plan_history (plan_id, actor_user_id, action, detail) values ($1, $2, $3, $4)`,
    [planId, actor, action, JSON.stringify(detail)],
  );
}

/** Reavalia os direitos de todas as assinaturas (dos dois modos) que têm preço deste plano. */
export async function recalcPlan(tx: Db, planId: string, reason: string): Promise<number> {
  const subs = await tx.query<{ stripe_subscription_id: string }>(
    `select distinct i.stripe_subscription_id
       from billing_subscription_items i
       join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
       join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
      where pp.plan_id = $1`,
    [planId],
  );
  for (const s of subs) await syncSubscriptionGrants(tx, s.stripe_subscription_id, reason);
  return subs.length;
}

/**
 * Define as plataformas com acesso completo (`all_access`, mensal e anual) do plano. Plataformas fora da lista
 * ficam inativas no plano (a linha fica, para histórico). Benefícios específicos (ex.: bônus do anual) não
 * mudam aqui. Devolve quantas assinaturas foram reavaliadas.
 */
export async function setPlanPlatforms(
  db: Db,
  planId: string,
  appKeys: string[],
  actor: string | null,
): Promise<{ changed: boolean; subscriptions: number } | null> {
  return db.transaction(async (tx) => {
    const [plan] = await tx.query<{ id: string }>(
      `select id from gamepro_plans where id = $1 for update`,
      [planId],
    );
    if (!plan) return null;
    const known = await tx.query<{ app_key: string }>(
      `select app_key from billing_applications where active and app_key = any($1::text[])`,
      [appKeys],
    );
    const wanted = new Set(known.map((k) => k.app_key));
    const current = await tx.query<{ app_key: string; active: boolean }>(
      `select app_key, active from gamepro_plan_entitlements
        where plan_id = $1 and entitlement_key = $2 and recurring_interval is null`,
      [planId, ALL_ACCESS],
    );
    const before = new Set(current.filter((c) => c.active).map((c) => c.app_key));
    const added = [...wanted].filter((k) => !before.has(k));
    const removed = [...before].filter((k) => !wanted.has(k));
    if (!added.length && !removed.length) return { changed: false, subscriptions: 0 };
    for (const k of added) {
      await tx.query(
        `insert into gamepro_plan_entitlements (plan_id, app_key, entitlement_key, recurring_interval, active)
         values ($1, $2, $3, null, true)
         on conflict (plan_id, app_key, entitlement_key, (coalesce(recurring_interval, '*')))
         do update set active = true, updated_at = now()`,
        [planId, k, ALL_ACCESS],
      );
    }
    for (const k of removed) {
      await tx.query(
        `update gamepro_plan_entitlements set active = false, updated_at = now()
          where plan_id = $1 and app_key = $2 and entitlement_key = $3 and recurring_interval is null`,
        [planId, k, ALL_ACCESS],
      );
    }
    await history(tx, planId, actor, 'plan.platforms', { added, removed });
    const subscriptions = await recalcPlan(tx, planId, `plan:${planId}`);
    return { changed: true, subscriptions };
  });
}

/** Liga ou desliga um benefício específico do plano e reavalia os assinantes. */
export async function toggleBenefit(
  db: Db,
  planId: string,
  benefitId: string,
  active: boolean,
  actor: string | null,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ app_key: string; entitlement_key: string }>(
      `update gamepro_plan_entitlements set active = $3, updated_at = now()
        where id = $2 and plan_id = $1 returning app_key, entitlement_key`,
      [planId, benefitId, active],
    );
    if (!row) return false;
    await history(tx, planId, actor, active ? 'benefit.enabled' : 'benefit.disabled', { ...row });
    await recalcPlan(tx, planId, `plan:${planId}`);
    return true;
  });
}

/** Nome, descrição e status. `inactive`/`draft` tiram o plano da venda; quem já assina mantém os direitos. */
export async function updatePlan(
  db: Db,
  planId: string,
  input: { name: string; description: string | null; status: PlanStatus },
  actor: string | null,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [before] = await tx.query<{ name: string; description: string | null; status: string }>(
      `select name, description, status from gamepro_plans where id = $1 for update`,
      [planId],
    );
    if (!before) return false;
    await tx.query(
      `update gamepro_plans set name = $2, description = $3, status = $4, updated_at = now() where id = $1`,
      [planId, input.name, input.description, input.status],
    );
    await history(tx, planId, actor, 'plan.updated', { before, after: input });
    return true;
  });
}

export async function planHistory(
  db: Db,
  planId: string,
): Promise<{ action: string; detail: unknown; created_at: string; actor: string | null }[]> {
  return db.query(
    `select h.action, h.detail, h.created_at, u.public_id as actor
       from gamepro_plan_history h left join users u on u.id = h.actor_user_id
      where h.plan_id = $1 order by h.created_at desc limit 50`,
    [planId],
  );
}
