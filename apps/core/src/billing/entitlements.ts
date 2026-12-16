import type { Db } from '../db/db.js';
import { grantStatusFor, type AccessStatus, type GrantStatus } from './states.js';

interface GrantRow {
  id: string;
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
  const [sub] = await tx.query<{
    user_id: string | null;
    access_status: AccessStatus;
    current_period_end: string | null;
    dispute_hold: boolean;
  }>(
    `select c.user_id, s.access_status, s.current_period_end, s.dispute_hold
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where s.stripe_subscription_id = $1 and c.link_status = 'linked'`,
    [subscriptionId],
  );
  const existing = await tx.query<GrantRow>(
    `select id, app_key, entitlement_key, status from entitlement_grants
      where source_type = 'subscription' and source_id = $1`,
    [subscriptionId],
  );
  const desired = sub
    ? await tx.query<{ app_key: string; entitlement_key: string }>(
        // Política só vale no mesmo modo da assinatura: produto de teste nunca concede em Live.
        `select distinct p.app_key, p.entitlement_key
           from billing_subscription_items i
           join billing_subscriptions s on s.stripe_subscription_id = i.stripe_subscription_id
           join billing_access_policies p on p.stripe_product_id = i.stripe_product_id and p.active
                                         and p.livemode = s.livemode
                                         -- Política por ciclo: conteúdo bônus só no plano anual (paridade WordPress).
                                         and (p.recurring_interval is null
                                              or p.recurring_interval = i.recurring_interval)
           join billing_applications a on a.app_key = p.app_key and a.active
          where i.stripe_subscription_id = $1`,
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
    if (next !== g.status) await setGrantStatus(tx, g.id, g.status, next, reason);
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
  }
  await tx.query(
    `update entitlement_grants set ends_at = $2, updated_at = now()
      where source_type = 'subscription' and source_id = $1 and ends_at is distinct from $2`,
    [subscriptionId, sub.current_period_end],
  );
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
      order by g.app_key, g.entitlement_key`,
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
