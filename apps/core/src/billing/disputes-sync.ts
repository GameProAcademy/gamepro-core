/**
 * Disputas históricas (anteriores ao webhook do Core, 16/12/2026). A Stripe não cancela a assinatura quando
 * o cliente contesta e GANHA a disputa (o dinheiro volta para ele): a assinatura segue `active` até o fim do
 * período. Sem esta sincronização o espelho não sabe da disputa e daria acesso a um período não pago
 * (achado da auditoria de 21/12: `sub_1U5859…`, disputa `du_1UC9siH3…` perdida).
 * Somente leitura na Stripe. Nunca envia e-mail (sem contexto de notificação).
 */
import type { Db } from '../db/db.js';
import { listAll, type StripeApi, type StripeObject } from './stripe-api.js';

export interface RemoteDispute {
  raw: StripeObject;
  id: string;
  status: string;
  charge: string | null;
  paymentIntent: string | null;
  subscription: string | null;
  /** Fim do período coberto pelo pagamento contestado (segundos); null = desconhecido. */
  coveredUntil: number | null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

/** Assinatura da fatura paga pelo pagamento (`payment_intent`), via invoice_payments → invoice. */
export async function subscriptionOfPaymentRemote(
  api: StripeApi,
  paymentIntent: string | null,
): Promise<{ subscription: string | null; coveredUntil: number | null }> {
  const none = { subscription: null, coveredUntil: null };
  if (!paymentIntent) return none;
  const page = (await api.get('/v1/invoice_payments', {
    'payment[type]': 'payment_intent',
    'payment[payment_intent]': paymentIntent,
    limit: 1,
  })) as { data?: { invoice?: unknown }[] };
  const invoiceId = str(page.data?.[0]?.invoice);
  if (!invoiceId) return none;
  const inv = (await api.get(`/v1/invoices/${invoiceId}`)) as {
    subscription?: unknown;
    parent?: { subscription_details?: { subscription?: unknown } | null } | null;
    lines?: { data?: { period?: { end?: unknown } }[] };
  };
  const ends = (inv.lines?.data ?? [])
    .map((l) => l.period?.end)
    .filter((v): v is number => typeof v === 'number');
  return {
    subscription: str(inv.parent?.subscription_details?.subscription) ?? str(inv.subscription),
    coveredUntil: ends.length ? Math.max(...ends) : null,
  };
}

/** Todas as disputas da conta, com a assinatura de cada uma (quando o pagamento é de uma fatura). */
export async function fetchDisputes(api: StripeApi, db?: Db): Promise<RemoteDispute[]> {
  const out: RemoteDispute[] = [];
  for (const raw of await listAll(api, '/v1/disputes')) {
    const d = raw as { id?: unknown; status?: unknown; charge?: unknown; payment_intent?: unknown };
    const id = str(d.id);
    if (!id) continue;
    const charge = str(d.charge);
    const paymentIntent = str(d.payment_intent);
    let subscription: string | null = null;
    if (db) {
      const [local] = await db.query<{ stripe_subscription_id: string | null }>(
        `select stripe_subscription_id from billing_invoices
          where (stripe_charge_id = $1 and $1::text is not null)
             or (stripe_payment_intent_id = $2 and $2::text is not null)
          order by updated_at desc limit 1`,
        [charge, paymentIntent],
      );
      subscription = local?.stripe_subscription_id ?? null;
    }
    const remote = await subscriptionOfPaymentRemote(api, paymentIntent);
    subscription ??= remote.subscription;
    const coveredUntil = remote.coveredUntil;
    out.push({
      raw,
      id,
      status: str(d.status) ?? 'unknown',
      charge,
      paymentIntent,
      subscription,
      coveredUntil,
    });
  }
  return out;
}

/**
 * Disputa aberta (cliente contestando) ou perdida (dinheiro devolvido) sobre o pagamento que cobre o período
 * ATUAL: o período não está pago e o acesso fica retido. Disputa sobre um período antigo, já pago de novo,
 * não retém (`coveredUntil` no passado).
 */
export function disputeBlocksNow(d: RemoteDispute, nowSeconds: number): boolean {
  if (!DISPUTE_BLOCKS_ACCESS.has(d.status) || !d.subscription) return false;
  return d.coveredUntil === null || d.coveredUntil > nowSeconds;
}

export const DISPUTE_BLOCKS_ACCESS = new Set([
  'warning_needs_response',
  'warning_under_review',
  'needs_response',
  'under_review',
  'lost',
]);
