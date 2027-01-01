/**
 * Google Analytics 4 pelo servidor (Measurement Protocol). O GamePro ID não carrega script do Google nem grava
 * cookie dele: só envia o passo da compra de quem já aceitou a medição no gamepro.gg (`gp_ga` no link).
 * Nunca vai e-mail, nome, IP ou identificador da conta.
 */
import type { Db } from '../db/db.js';

export interface GaClient {
  send(
    who: { clientId: string; sessionId?: string | null },
    name: 'view_subscribe_page' | 'begin_checkout' | 'start_trial' | 'purchase',
    params?: Record<string, unknown>,
  ): Promise<void>;
}

export function createGaClient(
  measurementId: string,
  apiSecret: string,
  fetchImpl: typeof fetch = fetch,
): GaClient {
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
  return {
    async send(who, name, params = {}) {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_id: who.clientId,
          consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
          events: [
            {
              name,
              params: {
                ...(who.sessionId ? { session_id: who.sessionId } : {}),
                engagement_time_msec: 1,
                ...params,
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      // Sem o endereço na mensagem: ele leva o segredo.
      if (!res.ok) throw new Error(`GA4 respondeu ${res.status}`);
    },
  };
}

/**
 * Envia o começo do teste e o primeiro pagamento de verdade, uma vez cada. Falha do Google não marca o envio: a
 * próxima passada tenta de novo, por até 30 dias.
 */
export async function sendGaConversions(db: Db, ga: GaClient, livemode: boolean): Promise<number> {
  const rows = await db.query<{
    id: string;
    client_id: string;
    session_id: string | null;
    plan: string | null;
    trial_due: boolean;
    invoice: string | null;
    amount: string | null;
    currency: string | null;
  }>(
    `select t.stripe_subscription_id as id, t.ga_client_id as client_id, t.ga_session_id as session_id,
            (select max(i.recurring_interval) from billing_subscription_items i
              where i.stripe_subscription_id = t.stripe_subscription_id) as plan,
            (t.ga_trial_at is null and s.trial_end is not null) as trial_due,
            p.stripe_invoice_id as invoice, p.amount_paid as amount, p.currency
       from billing_attributions t
       join billing_subscriptions s using (stripe_subscription_id)
       left join lateral (select stripe_invoice_id, amount_paid, currency from billing_invoices i
              where i.stripe_subscription_id = t.stripe_subscription_id and i.status = 'paid' and i.amount_paid > 0
              order by i.created_at limit 1) p on true
      where t.ga_client_id is not null and t.ga_purchase_at is null and t.livemode = $1
        and t.created_at > now() - interval '30 days'
        and ((t.ga_trial_at is null and s.trial_end is not null) or p.stripe_invoice_id is not null)
      order by t.created_at limit 20`,
    [livemode],
  );
  let sent = 0;
  for (const r of rows) {
    const who = { clientId: r.client_id, sessionId: r.session_id };
    const item = { item_id: 'passe_gamepro', item_name: 'Passe GamePro', item_variant: r.plan };
    if (r.trial_due) {
      await ga.send(who, 'start_trial', { plan_interval: r.plan });
      await db.query(
        'update billing_attributions set ga_trial_at = now() where stripe_subscription_id = $1',
        [r.id],
      );
      sent++;
    }
    if (r.invoice && r.currency) {
      const value = Number(r.amount) / 100;
      await ga.send(who, 'purchase', {
        transaction_id: r.invoice,
        value,
        currency: r.currency.toUpperCase(),
        items: [{ ...item, price: value, quantity: 1 }],
      });
      await db.query(
        'update billing_attributions set ga_purchase_at = now() where stripe_subscription_id = $1',
        [r.id],
      );
      sent++;
    }
  }
  return sent;
}
