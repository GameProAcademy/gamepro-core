/**
 * Onde cada membro entra hoje e se paga (lista de Membros, pedido do dono, 01/01/2027).
 *
 * `memberApps` responde, de uma vez para a página inteira, a mesma pergunta do login: `appAccessFor` (produto
 * ligado, exceção individual, conta admin, conta inativada na plataforma) e `paidAccessBlocked` (modo pago,
 * produto pago, direito vigente). Um teste compara as duas respostas, conta por conta.
 */
import type { Db } from '../db/db.js';
import { getPaymentMode } from '../billing/payment-mode.js';

/** Nome curto das tags. Produto novo aparece com o nome do catálogo. */
const SHORT_NAME: Record<string, string> = {
  cs2pro: 'Insights',
  academy: 'Academy',
  lobby: 'Lobby',
};

export interface MemberApp {
  key: string;
  label: string;
}

const GRANT = `select 1 from entitlement_grants g
                where g.user_id = u.id and g.status in ('active', 'grace') and g.starts_at <= now()`;

/** Produtos em que cada conta entra agora. Conta bloqueada não entra em nenhum. */
export async function memberApps(db: Db, userIds: string[]): Promise<Map<string, MemberApp[]>> {
  const out = new Map<string, MemberApp[]>();
  if (!userIds.length) return out;
  const mode = await getPaymentMode(db);
  const rows = await db.query<{ user_id: string; app_key: string; name: string }>(
    `select u.id as user_id, a.app_key, a.name
       from users u
       cross join billing_applications a
       cross join lateral (select exists (select 1 from admin_role_assignments r
                            where r.user_id = u.id and r.role = 'super_admin' and r.revoked_at is null) as yes) admin
       left join user_app_access o on o.user_id = u.id and o.app_key = a.app_key
       left join user_product_accounts p on p.user_id = u.id and p.app_key = a.app_key
      where u.id = any($1::uuid[]) and u.status = 'active' and a.launch_status <> 'disabled'
        -- Direito antigo do Passe, hoje mostrado como Lobby: não vira tag.
        and a.app_key <> 'community'
        and (admin.yes or coalesce(o.allowed, a.launch_status = 'enabled' and a.default_access))
        and coalesce(p.status, 'active') not in ('inactive', 'deleting', 'deleted')
        and ($2 = 'free' or a.pricing = 'free' or admin.yes
             or exists (${GRANT} and g.app_key = a.app_key)
             -- Produto pago fora de qualquer plano: vale qualquer Passe vigente.
             or (exists (${GRANT})
                 and not exists (select 1 from gamepro_plan_entitlements e
                                   join gamepro_plans pl on pl.id = e.plan_id and pl.status = 'active'
                                  where e.app_key = a.app_key and e.active)))
      order by a.sort_order, a.app_key`,
    [userIds, mode],
  );
  for (const r of rows) {
    const list = out.get(r.user_id) ?? [];
    list.push({ key: r.app_key, label: SHORT_NAME[r.app_key] ?? r.name });
    out.set(r.user_id, list);
  }
  return out;
}

export type MemberPlan = 'paid' | 'trial' | 'free';

/**
 * Situação de pagamento. `paid`: assinatura vigente (em dia ou em carência) já cobrada; `trial`: nos dias
 * grátis do Passe; `free`: o resto, inclusive quem foi liberado pelo admin sem pagar. Espera o alias `u`.
 */
export const MEMBER_PLAN_SQL = `(
  select coalesce(
    (select case when bool_or(s.stripe_status <> 'trialing') then 'paid'
                 when count(*) > 0 then 'trial' end
       from entitlement_grants g join billing_subscriptions s on s.stripe_subscription_id = g.source_id
      where g.user_id = u.id and g.source_type = 'subscription' and g.status in ('active', 'grace')),
    'free'))`;
