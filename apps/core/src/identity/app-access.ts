import { platformBlocked } from './platform-accounts.js';
import { getPaymentMode, type PaymentMode } from '../billing/payment-mode.js';
import type { Db } from '../db/db.js';

/**
 * Acesso por produto (ADR-0012). Autenticar no GamePro ID não dá acesso a todo produto: cada client OAuth
 * pertence a um produto (`oauth_clients.application_key`) e o Core decide se a conta pode entrar nele.
 * Plano pago e entitlements são outra camada (billing) e continuam valendo depois desta.
 */

/** O próprio painel do GamePro ID: toda conta ativa entra (é onde ela gerencia a identidade). */
export const ACCOUNT_APP = 'gamepro-account';

export type LaunchStatus = 'enabled' | 'reserved' | 'disabled';
export type AccessSource =
  | 'account_app'
  | 'unknown_app'
  | 'global_disabled'
  | 'admin'
  | 'override'
  | 'default'
  | 'user_disabled';

export interface AppAccess {
  appKey: string;
  allowed: boolean;
  source: AccessSource;
}

export interface ProductRow {
  app_key: string;
  name: string;
  launch_status: LaunchStatus;
  default_access: boolean;
  sort_order: number;
}

export interface ProductAccessRow extends ProductRow {
  override_allowed: boolean | null;
  override_reason: string | null;
  override_set_at: string | null;
  override_set_by: string | null;
}

/** Conta admin: papel super_admin vigente, conta ativa. Espera o id da conta em $1. */
const IS_SUPER_ADMIN = `exists (select 1 from admin_role_assignments r
    join users ru on ru.id = r.user_id and ru.status = 'active'
   where r.user_id = $1 and r.role = 'super_admin' and r.revoked_at is null)`;

/** Produto desligado barra todos. A conta admin entra nos demais, inclusive reservados (é quem prepara o lançamento). */
function decide(
  launch: LaunchStatus,
  defaultAccess: boolean,
  override: boolean | null,
  superAdmin: boolean,
): { allowed: boolean; source: AccessSource } {
  if (launch === 'disabled') return { allowed: false, source: 'global_disabled' };
  if (superAdmin) return { allowed: true, source: 'admin' };
  if (override !== null) return { allowed: override, source: 'override' };
  return { allowed: launch === 'enabled' && defaultAccess, source: 'default' };
}

/** Decisão para uma conta e um produto. Produto desconhecido é negado (fail-closed). */
export async function appAccessFor(db: Db, userId: string, appKey: string): Promise<AppAccess> {
  if (appKey === ACCOUNT_APP) return { appKey, allowed: true, source: 'account_app' };
  const [row] = await db.query<{
    launch_status: LaunchStatus;
    default_access: boolean;
    allowed: boolean | null;
    super_admin: boolean;
  }>(
    `select a.launch_status, a.default_access, o.allowed, ${IS_SUPER_ADMIN} as super_admin
       from billing_applications a
       left join user_app_access o on o.app_key = a.app_key and o.user_id = $1
      where a.app_key = $2`,
    [userId, appKey],
  );
  if (!row) return { appKey, allowed: false, source: 'unknown_app' };
  const decision = decide(row.launch_status, row.default_access, row.allowed, row.super_admin);
  // A própria pessoa inativou ou excluiu a conta desta plataforma no painel: não entra até reativar.
  if (decision.allowed && (await platformBlocked(db, userId, appKey))) {
    return { appKey, allowed: false, source: 'user_disabled' };
  }
  return { appKey, ...decision };
}

/** Todos os produtos, com a exceção individual (se houver) e a decisão final. */
export async function listAppAccess(
  db: Db,
  userId: string,
): Promise<(ProductAccessRow & { allowed: boolean; source: AccessSource })[]> {
  const rows = await db.query<ProductAccessRow & { super_admin: boolean }>(
    `select ${IS_SUPER_ADMIN} as super_admin, a.app_key, a.name, a.launch_status, a.default_access, a.sort_order,
            o.allowed as override_allowed, o.reason as override_reason, o.set_at as override_set_at,
            (select p.display_name from user_profiles p where p.user_id = o.set_by) as override_set_by
       from billing_applications a
       left join user_app_access o on o.app_key = a.app_key and o.user_id = $1
      order by a.sort_order, a.app_key`,
    [userId],
  );
  return rows.map(({ super_admin, ...r }) => ({
    ...r,
    ...decide(r.launch_status, r.default_access, r.override_allowed, super_admin),
  }));
}

export type OverrideChoice = 'default' | 'allow' | 'deny';

/**
 * Grava (ou remove) a exceção individual e o histórico na mesma transação. Devolve `false` se nada mudou.
 */
export async function setAppAccess(
  db: Db,
  input: {
    userId: string;
    appKey: string;
    choice: OverrideChoice;
    reason: string;
    actorId: string;
  },
): Promise<{ changed: boolean; previous: boolean | null; next: boolean | null }> {
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) throw new Error('reason_required');
  const next = input.choice === 'default' ? null : input.choice === 'allow';
  return db.transaction(async (tx) => {
    const [app] = await tx.query<{ app_key: string }>(
      'select app_key from billing_applications where app_key = $1',
      [input.appKey],
    );
    if (!app) throw new Error('unknown_app');
    const [cur] = await tx.query<{ allowed: boolean }>(
      'select allowed from user_app_access where user_id = $1 and app_key = $2 for update',
      [input.userId, input.appKey],
    );
    const previous = cur ? cur.allowed : null;
    if (previous === next) return { changed: false, previous, next };
    if (next === null) {
      await tx.query('delete from user_app_access where user_id = $1 and app_key = $2', [
        input.userId,
        input.appKey,
      ]);
    } else {
      await tx.query(
        `insert into user_app_access (user_id, app_key, allowed, reason, set_by)
         values ($1, $2, $3, $4, $5)
         on conflict (user_id, app_key) do update
           set allowed = excluded.allowed, reason = excluded.reason, set_by = excluded.set_by, set_at = now()`,
        [input.userId, input.appKey, next, reason, input.actorId],
      );
    }
    await tx.query(
      `insert into user_app_access_history (user_id, app_key, previous_allowed, new_allowed, reason, actor_id)
       values ($1, $2, $3, $4, $5, $6)`,
      [input.userId, input.appKey, previous, next, reason, input.actorId],
    );
    return { changed: true, previous, next };
  });
}

/** Regra global de um produto (super_admin). Registra estado anterior e novo. */
export async function setProductRule(
  db: Db,
  input: {
    appKey: string;
    launchStatus: LaunchStatus;
    defaultAccess: boolean;
    /** Grátis ou pago com o Pagamento Global ligado. Sem valor, fica como está. */
    pricing?: PaymentMode | undefined;
    reason: string;
    actorId: string;
  },
): Promise<{ changed: boolean }> {
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) throw new Error('reason_required');
  return db.transaction(async (tx) => {
    const [cur] = await tx.query<{
      launch_status: LaunchStatus;
      default_access: boolean;
      pricing: PaymentMode;
    }>(
      'select launch_status, default_access, pricing from billing_applications where app_key = $1 for update',
      [input.appKey],
    );
    if (!cur) throw new Error('unknown_app');
    const pricing = input.pricing ?? cur.pricing;
    if (
      cur.launch_status === input.launchStatus &&
      cur.default_access === input.defaultAccess &&
      cur.pricing === pricing
    ) {
      return { changed: false };
    }
    await tx.query(
      `update billing_applications set launch_status = $2, default_access = $3, updated_at = now(), updated_by = $4, pricing = $5
        where app_key = $1`,
      [input.appKey, input.launchStatus, input.defaultAccess, input.actorId, pricing],
    );
    await tx.query(
      `insert into application_settings_history (app_key, previous, next, reason, actor_id)
       values ($1, $2, $3, $4, $5)`,
      [
        input.appKey,
        JSON.stringify(cur),
        JSON.stringify({
          launch_status: input.launchStatus,
          default_access: input.defaultAccess,
          pricing,
        }),
        reason,
        input.actorId,
      ],
    );
    // A plataforma tem a própria trava de pagamento: recebe o modo dela, pelo aviso que já conhece.
    if (cur.pricing !== pricing && (await getPaymentMode(tx, { fresh: true })) === 'paid') {
      await tx.query(
        `insert into product_events (client_id, app_key, user_id, type, data)
         select client_id, application_key, null, 'commercial.mode',
                jsonb_build_object('payment_mode', $2::text,
                  'version', (extract(epoch from clock_timestamp()) * 1000000)::bigint::text)
           from oauth_clients
          where application_key = $1 and events_uri is not null and status = 'active'`,
        [input.appKey, pricing],
      );
    }
    return { changed: true };
  });
}

/** Aplicação de um client OAuth (null se o client não existe). */
export async function clientApplication(db: Db, clientId: string): Promise<string | null> {
  const [row] = await db.query<{ application_key: string }>(
    'select application_key from oauth_clients where client_id = $1',
    [clientId],
  );
  return row?.application_key ?? null;
}
