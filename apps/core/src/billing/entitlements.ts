import type { Db } from '../db/db.js';
import { enqueueEntitlementsEvent } from './entitlement-events.js';
import { grantStatusFor, type AccessStatus, type GrantStatus } from './states.js';

interface GrantRow {
  id: string;
  user_id: string;
  app_key: string;
  entitlement_key: string;
  status: GrantStatus;
}

/**
 * Sincroniza os direitos de acesso concedidos por uma assinatura com o estado dela e com as políticas
 * de acesso dos produtos assinados. Sem usuário vinculado não concede nada (nunca por e-mail). Cada mudança
 * de status fica em `entitlement_history`. Deve rodar dentro da transação que mudou a assinatura.
 */
export async function syncSubscriptionGrants(
  tx: Db,
  subscriptionId: string,
  reason: string,
): Promise<void> {
  const changed = new Map<string, Set<string>>();
  const touch = (userId: string, app: string) => {
    if (!userId) return;
    const s = changed.get(userId) ?? new Set<string>();
    s.add(app);
    changed.set(userId, s);
  };
  await applySubscriptionGrants(tx, subscriptionId, reason, touch);
  // As plataformas recebem a foto nova dos direitos (fila assinada, na mesma transação).
  // Ordem fixa: duas transações com as mesmas pessoas nunca esperam uma pela outra.
  for (const [userId, apps] of [...changed].sort(([a], [b]) => a.localeCompare(b)))
    await enqueueEntitlementsEvent(tx, userId, [...apps]);
}

async function applySubscriptionGrants(
  tx: Db,
  subscriptionId: string,
  reason: string,
  touch: (userId: string, app: string) => void,
): Promise<void> {
  const [sub] = await tx.query<{
    user_id: string | null;
    access_status: AccessStatus;
    current_period_end: string | null;
    dispute_hold: boolean;
  }>(
    `select c.user_id, s.access_status, s.current_period_end, s.dispute_hold
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where s.stripe_subscription_id = $1 and c.link_status = 'linked'
        -- Excluída da migração por decisão do dono: nunca concede (como se não estivesse vinculada).
        and not exists (select 1 from billing_migration_exclusions x
                         where x.stripe_subscription_id = s.stripe_subscription_id)`,
    [subscriptionId],
  );
  const existing = await tx.query<GrantRow>(
    `select id, user_id, app_key, entitlement_key, status from entitlement_grants
      where source_type = 'subscription' and source_id = $1`,
    [subscriptionId],
  );
  // Benefícios vêm do plano GamePro do preço assinado; preço fora de qualquer plano usa a política antiga
  // do produto (compatibilidade). Política só vale no mesmo modo da assinatura: teste nunca concede em Live.
  const desired = sub
    ? await tx.query<{ app_key: string; entitlement_key: string }>(
        `select distinct e.app_key, e.entitlement_key
           from billing_subscription_items i
           join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
           join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
           join gamepro_plan_entitlements e on e.plan_id = pp.plan_id and e.active
                                            and (e.recurring_interval is null
                                                 or e.recurring_interval = i.recurring_interval)
           join billing_applications a on a.app_key = e.app_key and a.active
          where i.stripe_subscription_id = $1
         union
         select distinct p.app_key, p.entitlement_key
           from billing_subscription_items i
           join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
           join billing_access_policies p on p.stripe_product_id = i.stripe_product_id and p.active
                                         and p.livemode = s.livemode
                                         -- Política por ciclo: conteúdo bônus só no plano anual (paridade WordPress).
                                         and (p.recurring_interval is null
                                              or p.recurring_interval = i.recurring_interval)
           join billing_applications a on a.app_key = p.app_key and a.active
          where i.stripe_subscription_id = $1
            and not exists (select 1 from gamepro_plan_prices pp
                             where pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode)`,
        [subscriptionId],
      )
    : [];
  let target = sub ? grantStatusFor(sub.access_status) : null;
  // Disputa aberta: os direitos pagos desta assinatura ficam suspensos (outros produtos não são afetados).
  if (sub?.dispute_hold && (target === 'active' || target === 'grace')) target = 'suspended';

  const key = (app: string, ent: string) => `${app} ${ent}`;
  const wanted = new Set(desired.map((d) => key(d.app_key, d.entitlement_key)));

  for (const g of existing) {
    const next: GrantStatus | null = wanted.has(key(g.app_key, g.entitlement_key))
      ? (target ?? 'revoked')
      : 'revoked';
    if (next !== g.status) {
      await setGrantStatus(tx, g.id, g.status, next, reason);
      touch(g.user_id, g.app_key);
    }
  }
  if (!sub || !target) return;
  const have = new Set(existing.map((g) => key(g.app_key, g.entitlement_key)));
  for (const d of desired) {
    if (have.has(key(d.app_key, d.entitlement_key))) continue;
    const [created] = await tx.query<{ id: string }>(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, ends_at)
       values ($1, $2, $3, 'subscription', $4, $5, $6) returning id`,
      [
        sub.user_id ?? '',
        d.app_key,
        d.entitlement_key,
        subscriptionId,
        target,
        sub.current_period_end,
      ],
    );
    await tx.query(
      `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, null, $2, $3)`,
      [created?.id ?? '', target, reason],
    );
    touch(sub.user_id ?? '', d.app_key);
  }
  const renewed = await tx.query<{ user_id: string; app_key: string }>(
    `update entitlement_grants set ends_at = $2, updated_at = now()
      where source_type = 'subscription' and source_id = $1 and ends_at is distinct from $2
      returning user_id, app_key`,
    [subscriptionId, sub.current_period_end],
  );
  for (const r of renewed) touch(r.user_id, r.app_key);
}

async function setGrantStatus(
  tx: Db,
  id: string,
  from: GrantStatus,
  to: GrantStatus,
  reason: string,
): Promise<void> {
  await tx.query(`update entitlement_grants set status = $2, updated_at = now() where id = $1`, [
    id,
    to,
  ]);
  await tx.query(
    `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, $2, $3, $4)`,
    [id, from, to, reason],
  );
}

export interface EffectiveEntitlement {
  app: string;
  entitlement: string;
  status: 'active' | 'grace';
  sources: string[];
  endsAt: string | null;
}

/** Direitos vigentes (ativos ou em carência) de um usuário ativo, opcionalmente filtrados por aplicação. */
export async function effectiveEntitlements(
  db: Db,
  userId: string,
  appKey?: string,
): Promise<EffectiveEntitlement[]> {
  const rows = await db.query<{
    app_key: string;
    entitlement_key: string;
    status: 'active' | 'grace';
    source_type: string;
    ends_at: string | null;
  }>(
    `select g.app_key, g.entitlement_key, g.status, g.source_type, g.ends_at
       from entitlement_grants g join users u on u.id = g.user_id and u.status = 'active'
      where g.user_id = $1 and g.status in ('active', 'grace')
        and g.starts_at <= now() and ($2::text is null or g.app_key = $2)
     union all
     -- Conta admin (super_admin ativo): acesso eterno a todos os produtos e direitos do catálogo,
     -- sem prazo, ciclo ou pagamento. Não depende de grant (nada para expirar ou revogar).
     select k.app_key, k.entitlement_key, 'active', 'admin', null
       from (select a.app_key, 'all_access' as entitlement_key from billing_applications a where a.active
             union
             select e.app_key, e.entitlement_key from gamepro_plan_entitlements e
               join gamepro_plans p on p.id = e.plan_id and p.status = 'active'
               join billing_applications a on a.app_key = e.app_key and a.active
              where e.active) k
      where ($2::text is null or k.app_key = $2)
        and exists (select 1 from admin_role_assignments r join users u on u.id = r.user_id and u.status = 'active'
                     where r.user_id = $1 and r.role = 'super_admin' and r.revoked_at is null)
      order by 1, 2`,
    [userId, appKey ?? null],
  );
  const merged = new Map<string, EffectiveEntitlement>();
  for (const r of rows) {
    const k = `${r.app_key} ${r.entitlement_key}`;
    const endsAt = r.ends_at === null ? null : new Date(r.ends_at).toISOString();
    const cur = merged.get(k);
    if (!cur) {
      merged.set(k, {
        app: r.app_key,
        entitlement: r.entitlement_key,
        status: r.status,
        sources: [r.source_type],
        endsAt,
      });
      continue;
    }
    if (r.status === 'active') cur.status = 'active';
    if (!cur.sources.includes(r.source_type)) cur.sources.push(r.source_type);
    if (cur.endsAt !== null && (endsAt === null || endsAt > cur.endsAt)) cur.endsAt = endsAt;
  }
  return [...merged.values()];
}
