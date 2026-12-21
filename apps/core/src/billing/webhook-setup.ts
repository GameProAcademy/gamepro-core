/**
 * Conferência dos eventos do webhook do Core na Stripe (Missão 3.0, problema 2).
 * - Só mexe no endpoint cujo URL é exatamente `${issuer}/v1/stripe/webhook`; qualquer outro (ex.: o do
 *   WordPress) é ignorado.
 * - Só **acrescenta** eventos que o processador trata; nunca remove nada nem troca o segredo.
 */
import type { StripeApi } from './stripe-api.js';
import { listAll } from './stripe-api.js';

/** Eventos que o processador do Core trata (espelha o `switch` de processor.ts; há teste). */
export const HANDLED_EVENTS = [
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'customer.subscription.trial_will_end',
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.created',
  'customer.updated',
  'invoice.created',
  'invoice.finalized',
  'invoice.paid',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
  'invoice.payment_action_required',
  'invoice.voided',
  'invoice.marked_uncollectible',
  'invoice.upcoming',
  'charge.refunded',
  'refund.created',
  'refund.updated',
  'charge.refund.updated',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
] as const;

export interface WebhookCheck {
  found: boolean;
  endpointId: string | null;
  status: string | null;
  missing: string[];
  /** Outros endpoints na conta (só contagem; nunca alterados). */
  others: number;
}

export function coreWebhookUrl(issuer: string): string {
  return `${issuer.replace(/\/$/, '')}/v1/stripe/webhook`;
}

export async function checkCoreWebhook(api: StripeApi, issuer: string): Promise<WebhookCheck> {
  const url = coreWebhookUrl(issuer);
  const all = await listAll(api, '/v1/webhook_endpoints');
  const mine = all.find((w) => w.url === url);
  if (!mine)
    return {
      found: false,
      endpointId: null,
      status: null,
      missing: [...HANDLED_EVENTS],
      others: all.length,
    };
  const enabled = new Set(
    Array.isArray(mine.enabled_events) ? mine.enabled_events.map(String) : [],
  );
  const missing = enabled.has('*') ? [] : HANDLED_EVENTS.filter((ev) => !enabled.has(ev));
  return {
    found: true,
    endpointId: String(mine.id),
    status: typeof mine.status === 'string' ? mine.status : null,
    missing,
    others: all.length - 1,
  };
}

/** Acrescenta os eventos faltantes ao endpoint do Core (mantém os que já existem). */
export async function addMissingCoreEvents(
  api: StripeApi,
  issuer: string,
): Promise<{ added: string[]; endpointId: string | null }> {
  const check = await checkCoreWebhook(api, issuer);
  if (!check.found || !check.endpointId || !check.missing.length)
    return { added: [], endpointId: check.endpointId };
  const id = check.endpointId;
  if (!/^we_[A-Za-z0-9]+$/.test(id)) throw new Error('endpoint inválido');
  const current = await api.get(`/v1/webhook_endpoints/${id}`);
  if (current.url !== coreWebhookUrl(issuer)) throw new Error('endpoint não é o do Core');
  const enabled = Array.isArray(current.enabled_events) ? current.enabled_events.map(String) : [];
  const next = [...new Set([...enabled, ...check.missing])].sort();
  await api.post(`/v1/webhook_endpoints/${id}`, { enabled_events: next });
  return { added: check.missing, endpointId: id };
}
