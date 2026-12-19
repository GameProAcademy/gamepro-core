import type { Db } from '../db/db.js';

export const ADMIN_ROLES = [
  'super_admin',
  'billing_admin',
  'billing_support',
  'finance_readonly',
  'subscription_manager',
  'auditor',
  'user_admin',
  'user_support',
] as const;
/** Papéis do Admin de cobrança (os de membros não veem cobrança). */
const BILLING_ROLES = [
  'super_admin',
  'billing_admin',
  'billing_support',
  'finance_readonly',
  'subscription_manager',
  'auditor',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export type Permission =
  | 'view'
  | 'finance'
  | 'customer_link'
  | 'subscription_manage'
  | 'catalog'
  | 'coupons'
  | 'refund'
  | 'dispute_review'
  | 'entitlements_manual'
  | 'events_reprocess'
  | 'reconcile'
  | 'migration'
  | 'settings'
  | 'roles'
  | 'audit'
  | 'users_view'
  | 'users_manage'
  | 'users_ips'
  | 'apps_access'
  | 'apps_global'
  | 'clients_manage';

/** Matriz de permissões (docs/subscriptions/rbac.md). Menor privilégio: reembolso só billing_admin/super_admin. */
export const MATRIX: Record<Permission, readonly AdminRole[]> = {
  view: BILLING_ROLES,
  finance: ['super_admin', 'billing_admin', 'finance_readonly', 'auditor'],
  customer_link: ['super_admin', 'billing_admin', 'billing_support'],
  subscription_manage: ['super_admin', 'billing_admin', 'subscription_manager'],
  catalog: ['super_admin', 'billing_admin'],
  coupons: ['super_admin', 'billing_admin', 'subscription_manager'],
  refund: ['super_admin', 'billing_admin'],
  dispute_review: ['super_admin', 'billing_admin'],
  entitlements_manual: ['super_admin', 'billing_admin'],
  events_reprocess: ['super_admin', 'billing_admin'],
  reconcile: ['super_admin', 'billing_admin'],
  migration: ['super_admin'],
  settings: ['super_admin', 'billing_admin'],
  roles: ['super_admin'],
  audit: ['super_admin', 'auditor'],
  // Membros (/account/admin): suporte só vê; bloquear, criar e encerrar sessões exige user_admin.
  users_view: ['super_admin', 'user_admin', 'user_support', 'auditor'],
  users_manage: ['super_admin', 'user_admin'],
  // IP é dado pessoal: só quem administra membros ou audita.
  users_ips: ['super_admin', 'user_admin', 'auditor'],
  // Acesso por produto (ADR-0012): exceção individual com user_admin; regra global só super_admin.
  apps_access: ['super_admin', 'user_admin'],
  apps_global: ['super_admin'],
  // Clients OIDC dos produtos (segredos): só super_admin.
  clients_manage: ['super_admin'],
};

export function can(roles: readonly AdminRole[], perm: Permission): boolean {
  return roles.some((r) => MATRIX[perm].includes(r));
}

export async function rolesOf(db: Db, userId: string): Promise<AdminRole[]> {
  const rows = await db.query<{ role: AdminRole }>(
    `select role from admin_role_assignments where user_id = $1 and revoked_at is null order by role`,
    [userId],
  );
  return rows.map((r) => r.role);
}

/** Concede um papel (idempotente). O primeiro super_admin é criado pela CLI (`admin:grant`). */
export async function grantRole(
  db: Db,
  userId: string,
  role: AdminRole,
  grantedBy: string | null,
): Promise<boolean> {
  const rows = await db.query(
    `insert into admin_role_assignments (user_id, role, granted_by) values ($1, $2, $3)
     on conflict (user_id, role) where revoked_at is null do nothing returning id`,
    [userId, role, grantedBy],
  );
  return rows.length > 0;
}

/** Funções que nunca podem ser removidas (decisão do dono): super_admin é permanente, até para si mesmo. */
export const PERMANENT_ROLES: readonly AdminRole[] = ['super_admin'];

export async function revokeRole(
  db: Db,
  userId: string,
  role: AdminRole,
  revokedBy: string,
): Promise<boolean> {
  // O banco também recusa (migration 0011); aqui nem chega a tentar.
  if (PERMANENT_ROLES.includes(role)) return false;
  const rows = await db.query(
    `update admin_role_assignments set revoked_at = now(), revoked_by = $3
      where user_id = $1 and role = $2 and revoked_at is null returning id`,
    [userId, role, revokedBy],
  );
  return rows.length > 0;
}
