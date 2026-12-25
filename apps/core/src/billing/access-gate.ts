/**
 * Portão de acesso pago no login (pedido do dono de 21/12/2026).
 *
 * Com o Pagamento Global ligado, cada plataforma paga (Academy, Insights e produtos futuros com plano no
 * catálogo) tem dois estados para a conta:
 *  - plano em dia, liberação manual ou conta admin → acesso total;
 *  - carência / falha de pagamento → entra normalmente; o app mostra o popup e bloqueia o envio de demos;
 *  - fim da carência (ou sem plano) → nenhum acesso: ao tentar entrar, o GamePro ID mostra o motivo e leva
 *    a pessoa para https://id.gamepro.gg/subscribe (com a sessão do ID aberta, a compra fica na conta dela).
 *
 * A decisão usa os direitos vigentes (effectiveEntitlements: ativos ou em carência; conta admin sempre).
 */
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { effectiveEntitlements } from './entitlements.js';
import { getPaymentMode } from './payment-mode.js';

export type AccessEndedReason = 'payment' | 'canceled' | 'manual' | 'none';

/** O produto é vendido pelo catálogo (tem direito em algum plano ativo)? Produto fora do catálogo não paga. */
async function isPaidProduct(db: Db, appKey: string): Promise<boolean> {
  const [row] = await db.query<{ ok: boolean }>(
    `select exists (select 1 from gamepro_plan_entitlements e
                      join gamepro_plans p on p.id = e.plan_id and p.status = 'active'
                     where e.app_key = $1 and e.active) as ok`,
    [appKey],
  );
  return Boolean(row?.ok);
}

/**
 * Produtos gratuitos por decisão do dono (25/12/2026: "o lobby é grátis, ponha um botão de cadastro"). Lista
 * fechada: um produto pago com o plano desativado por um momento nunca abre o cadastro por engano.
 */
const FREE_SIGNUP_APPS: ReadonlySet<string> = new Set(['lobby']);

/**
 * Com o Pagamento Global ligado, a conta nova sem compra só é aceita quando o login começou num produto
 * gratuito, lançado e fora do catálogo pago. A conta criada entra só nele: os demais seguem barrados por
 * `paidAccessBlocked`.
 */
export async function freeSignupAllowed(db: Db, appKey: string): Promise<boolean> {
  if (!FREE_SIGNUP_APPS.has(appKey)) return false;
  const [row] = await db.query<{ ok: boolean }>(
    `select (launch_status = 'enabled' and default_access) as ok from billing_applications where app_key = $1`,
    [appKey],
  );
  return Boolean(row?.ok) && !(await isPaidProduct(db, appKey));
}

/** true = a conta não pode entrar neste produto por falta de Passe (modo pago, produto pago, sem direito). */
export async function paidAccessBlocked(db: Db, userId: string, appKey: string): Promise<boolean> {
  if (!appKey) return false;
  if ((await getPaymentMode(db)) !== 'paid') return false;
  if (!(await isPaidProduct(db, appKey))) return false;
  return (await effectiveEntitlements(db, userId, appKey)).length === 0;
}

/** Por que o acesso acabou (para a mensagem): pagamento, cancelamento, fim da liberação manual ou sem plano. */
export async function accessEndedReason(db: Db, userId: string): Promise<AccessEndedReason> {
  const [sub] = await db.query<{
    access_status: string;
    stripe_status: string;
    last_payment_issue: string | null;
  }>(
    `select s.access_status, s.stripe_status, s.last_payment_issue
       from billing_subscriptions s join billing_customers c on c.id = s.customer_id
      where c.user_id = $1 and c.link_status = 'linked'
      order by s.updated_at desc limit 1`,
    [userId],
  );
  if (sub) {
    if (sub.access_status === 'suspended' || sub.last_payment_issue) return 'payment';
    if (['unpaid', 'past_due', 'incomplete_expired'].includes(sub.stripe_status)) return 'payment';
    return 'canceled';
  }
  const [manual] = await db.query<{ n: number }>(
    `select count(*)::int as n from entitlement_grants
      where user_id = $1 and source_type in ('manual', 'legacy_review', 'import')`,
    [userId],
  );
  return (manual?.n ?? 0) > 0 ? 'manual' : 'none';
}

type Key =
  | 'payment'
  | 'canceled'
  | 'manual'
  | 'none'
  | 'leadPayment'
  | 'leadCanceled'
  | 'leadManual'
  | 'leadNone'
  | 'redirect'
  | 'cta';

const T: Record<Locale, Record<Key, string>> = {
  'pt-BR': {
    payment: 'Seu acesso foi bloqueado por falta de pagamento',
    canceled: 'Sua assinatura terminou',
    manual: 'A liberação da sua conta terminou',
    none: 'Esta conta ainda não tem o Passe GamePro',
    leadPayment:
      'O período de carência acabou sem a confirmação do pagamento do Passe GamePro. Por isso o acesso a todas as plataformas GamePro foi bloqueado. Renove a assinatura para voltar na hora — seus dados continuam guardados.',
    leadCanceled:
      'A assinatura do Passe GamePro foi cancelada e o período pago terminou. Assine de novo para voltar a todas as plataformas GamePro — seus dados continuam guardados.',
    leadManual:
      'O período de acesso liberado para a sua conta terminou. Assine o Passe GamePro para continuar usando as plataformas GamePro — seus dados continuam guardados.',
    leadNone:
      'As plataformas GamePro são liberadas pelo Passe GamePro. Assine para entrar — sua conta e seus dados continuam guardados.',
    redirect: 'Levando você para a página de planos…',
    cta: 'Ver planos e assinar',
  },
  'pt-PT': {
    payment: 'O seu acesso foi bloqueado por falta de pagamento',
    canceled: 'A sua subscrição terminou',
    manual: 'O acesso concedido à sua conta terminou',
    none: 'Esta conta ainda não tem o Passe GamePro',
    leadPayment:
      'O período de carência terminou sem a confirmação do pagamento do Passe GamePro. Por isso o acesso a todas as plataformas GamePro foi bloqueado. Renove a subscrição para voltar de imediato — os seus dados continuam guardados.',
    leadCanceled:
      'A subscrição do Passe GamePro foi cancelada e o período pago terminou. Subscreva de novo para voltar a todas as plataformas GamePro — os seus dados continuam guardados.',
    leadManual:
      'O período de acesso concedido à sua conta terminou. Subscreva o Passe GamePro para continuar a usar as plataformas GamePro — os seus dados continuam guardados.',
    leadNone:
      'As plataformas GamePro são desbloqueadas pelo Passe GamePro. Subscreva para entrar — a sua conta e os seus dados continuam guardados.',
    redirect: 'A levá-lo para a página de planos…',
    cta: 'Ver planos e subscrever',
  },
  en: {
    payment: 'Your access was blocked because payment failed',
    canceled: 'Your subscription has ended',
    manual: 'Your account’s granted access has ended',
    none: 'This account doesn’t have the GamePro Pass yet',
    leadPayment:
      'The grace period ended without a confirmed GamePro Pass payment, so access to every GamePro platform was blocked. Renew your subscription to get back in right away — your data is kept safe.',
    leadCanceled:
      'Your GamePro Pass subscription was canceled and the paid period is over. Subscribe again to get back into every GamePro platform — your data is kept safe.',
    leadManual:
      'The access period granted to your account is over. Subscribe to the GamePro Pass to keep using the GamePro platforms — your data is kept safe.',
    leadNone:
      'The GamePro platforms are unlocked by the GamePro Pass. Subscribe to get in — your account and data are kept safe.',
    redirect: 'Taking you to the plans page…',
    cta: 'See plans and subscribe',
  },
  es: {
    payment: 'Tu acceso se bloqueó por falta de pago',
    canceled: 'Tu suscripción terminó',
    manual: 'El acceso concedido a tu cuenta terminó',
    none: 'Esta cuenta aún no tiene el Pase GamePro',
    leadPayment:
      'El período de gracia terminó sin la confirmación del pago del Pase GamePro, por eso se bloqueó el acceso a todas las plataformas GamePro. Renueva la suscripción para volver al instante — tus datos siguen guardados.',
    leadCanceled:
      'La suscripción del Pase GamePro se canceló y el período pagado terminó. Suscríbete de nuevo para volver a todas las plataformas GamePro — tus datos siguen guardados.',
    leadManual:
      'El período de acceso concedido a tu cuenta terminó. Suscríbete al Pase GamePro para seguir usando las plataformas GamePro — tus datos siguen guardados.',
    leadNone:
      'Las plataformas GamePro se desbloquean con el Pase GamePro. Suscríbete para entrar — tu cuenta y tus datos siguen guardados.',
    redirect: 'Llevándote a la página de planes…',
    cta: 'Ver planes y suscribirme',
  },
  fr: {
    payment: 'Votre accès a été bloqué faute de paiement',
    canceled: 'Votre abonnement est terminé',
    manual: 'L’accès accordé à votre compte est terminé',
    none: 'Ce compte n’a pas encore le Pass GamePro',
    leadPayment:
      'La période de grâce s’est terminée sans paiement confirmé du Pass GamePro : l’accès à toutes les plateformes GamePro a donc été bloqué. Renouvelez votre abonnement pour revenir tout de suite — vos données sont conservées.',
    leadCanceled:
      'Votre abonnement au Pass GamePro a été résilié et la période payée est terminée. Abonnez-vous de nouveau pour retrouver toutes les plateformes GamePro — vos données sont conservées.',
    leadManual:
      'La période d’accès accordée à votre compte est terminée. Abonnez-vous au Pass GamePro pour continuer à utiliser les plateformes GamePro — vos données sont conservées.',
    leadNone:
      'Les plateformes GamePro sont débloquées par le Pass GamePro. Abonnez-vous pour entrer — votre compte et vos données sont conservés.',
    redirect: 'Redirection vers la page des formules…',
    cta: 'Voir les formules et m’abonner',
  },
};

const LEAD: Record<AccessEndedReason, Key> = {
  payment: 'leadPayment',
  canceled: 'leadCanceled',
  manual: 'leadManual',
  none: 'leadNone',
};

export function accessEndedText(locale: Locale, reason: AccessEndedReason) {
  const m = T[locale];
  return { heading: m[reason], lead: m[LEAD[reason]], redirect: m.redirect, cta: m.cta };
}
