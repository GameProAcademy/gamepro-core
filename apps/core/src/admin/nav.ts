import type { Permission } from '../billing/rbac.js';
import { a } from '../i18n/admin-text.js';
import type { Icon } from '../ui/art.js';

/** Item de menu da equipe. `label` traduz no idioma da página. */
export interface NavEntry {
  key: string;
  href: string;
  label: () => string;
  icon: Icon;
  perm: Permission;
}

export interface NavGroup {
  key: 'admin' | 'billing' | 'system';
  label: () => string;
  icon: Icon;
  items: NavEntry[];
}

const B = '/admin/subscriptions';

/**
 * Menu da equipe na barra lateral da conta: Administração (membros), Cobrança (operação comercial) e Sistema
 * (dados técnicos: funções, auditoria, webhooks, reconciliação, migração). Cada item aparece só para quem tem
 * a permissão; a rota checa de novo.
 */
export const ADMIN_NAV: NavGroup[] = [
  {
    key: 'admin',
    label: () => a('Administração'),
    icon: 'grid',
    items: [
      {
        key: 'admin',
        href: '/account/admin',
        label: () => a('Painel admin'),
        icon: 'grid',
        perm: 'users_view',
      },
      {
        key: 'members',
        href: '/account/admin/members',
        label: () => a('Membros'),
        icon: 'users',
        perm: 'users_view',
      },
      {
        key: 'products',
        href: '/account/admin/products',
        label: () => a('Produtos'),
        icon: 'layers',
        perm: 'apps_global',
      },
      {
        key: 'clients',
        href: '/account/admin/clients',
        label: () => a('Apps OAuth'),
        icon: 'link',
        perm: 'clients_manage',
      },
    ],
  },
  {
    key: 'billing',
    label: () => a('Cobrança'),
    icon: 'card',
    items: [
      {
        key: 'billing.dashboard',
        href: B,
        label: () => a('Visão geral'),
        icon: 'target',
        perm: 'view',
      },
      {
        key: 'billing.customers',
        href: `${B}/customers`,
        label: () => a('Clientes'),
        icon: 'users',
        perm: 'view',
      },
      {
        key: 'billing.subscriptions',
        href: `${B}/subscriptions`,
        label: () => a('Assinaturas'),
        icon: 'card',
        perm: 'view',
      },
      {
        key: 'billing.plans',
        href: `${B}/plans`,
        label: () => a('Planos GamePro'),
        icon: 'crown',
        perm: 'view',
      },
      {
        key: 'billing.catalog',
        href: `${B}/catalog`,
        label: () => a('Planos e acessos'),
        icon: 'layers',
        perm: 'view',
      },
      {
        key: 'billing.coupons',
        href: `${B}/coupons`,
        label: () => a('Cupons'),
        icon: 'tag',
        perm: 'view',
      },
      {
        key: 'billing.finance',
        href: `${B}/finance`,
        label: () => a('Faturas e reembolsos'),
        icon: 'receipt',
        perm: 'finance',
      },
      {
        key: 'billing.disputes',
        href: `${B}/disputes`,
        label: () => a('Disputas'),
        icon: 'alert',
        perm: 'view',
      },
      {
        key: 'billing.legacy',
        href: `${B}/legacy-access`,
        label: () => a('Revisão de acesso legado'),
        icon: 'users',
        perm: 'view',
      },
      {
        key: 'billing.reviews',
        href: `${B}/reviews`,
        label: () => a('Revisões'),
        icon: 'alert',
        perm: 'view',
      },
      {
        key: 'billing.entitlements',
        href: `${B}/entitlements`,
        label: () => a('Acessos concedidos'),
        icon: 'key',
        perm: 'view',
      },
      {
        key: 'billing.reports',
        href: `${B}/reports`,
        label: () => a('Relatórios'),
        icon: 'chart',
        perm: 'finance',
      },
      {
        key: 'billing.settings',
        href: `${B}/settings`,
        label: () => a('Configurações de venda'),
        icon: 'sliders',
        perm: 'settings',
      },
    ],
  },
  {
    key: 'system',
    label: () => a('Sistema'),
    icon: 'server',
    items: [
      {
        key: 'system.roles',
        href: `${B}/roles`,
        label: () => a('Funções da equipe'),
        icon: 'crown',
        perm: 'roles',
      },
      {
        key: 'system.audit',
        href: `${B}/audit`,
        label: () => a('Registro de auditoria'),
        icon: 'clock',
        perm: 'audit',
      },
      {
        key: 'system.events',
        href: `${B}/events`,
        label: () => a('Eventos da Stripe'),
        icon: 'bolt',
        perm: 'view',
      },
      {
        key: 'system.reconcile',
        href: `${B}/reconcile`,
        label: () => a('Reconciliação'),
        icon: 'refresh',
        perm: 'view',
      },
      {
        key: 'system.migration',
        href: `${B}/migration`,
        label: () => a('Migração WordPress'),
        icon: 'download',
        perm: 'migration',
      },
    ],
  },
];
