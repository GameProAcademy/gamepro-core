/**
 * Mudar do Passe mensal para o anual (botão da página Bônus; dono, 01/01/2027).
 *
 * A confirmação é da Stripe: o Portal do Cliente abre direto na troca (`subscription_update_confirm`), mostra o valor
 * a pagar agora, já com o crédito do mês em curso, e só muda depois do "confirmar" da pessoa. O destino é sempre o
 * preço anual do mesmo plano e do mesmo mercado do mensal dela; nada vem do navegador.
 */
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import type { BillingRuntime } from './checkout.js';
import { STRIPE_LOCALE } from './checkout.js';
import type { StripeApi } from './stripe-api.js';

export interface YearlyTarget {
  subscription: string;
  customer: string;
  monthlyPrice: string;
  yearlyPrice: string;
  yearlyProduct: string;
  amount: number;
  currency: string;
}

/** Assinatura mensal em dia da pessoa e o anual equivalente. `null`: não dá para trocar por aqui. */
export async function yearlyTarget(
  db: Db,
  rt: BillingRuntime,
  userId: string,
): Promise<YearlyTarget | null> {
  const [row] = await db.query<{
    subscription: string;
    customer: string;
    monthly_price: string;
    yearly_price: string;
    yearly_product: string;
    amount: string;
    currency: string;
  }>(
    `select s.stripe_subscription_id as subscription, c.stripe_customer_id as customer,
            i.stripe_price_id as monthly_price, y.stripe_price_id as yearly_price,
            y.stripe_product_id as yearly_product, y.unit_amount as amount, y.currency
       from billing_subscriptions s
       join billing_customers c on c.id = s.customer_id and c.user_id = $1 and c.link_status = 'linked'
       join billing_subscription_items i on i.stripe_subscription_id = s.stripe_subscription_id
                                        and i.recurring_interval = 'month'
       join billing_prices m on m.stripe_price_id = i.stripe_price_id
       join gamepro_plan_prices mp on mp.stripe_price_id = m.stripe_price_id and mp.livemode = s.livemode
       join gamepro_plan_prices yp on yp.plan_id = mp.plan_id and yp.livemode = mp.livemode
                                  and yp.market is not distinct from mp.market
       join billing_prices y on y.stripe_price_id = yp.stripe_price_id and y.recurring_interval = 'year'
                            and y.currency = m.currency and y.active and y.checkout_enabled
      where s.livemode = $2 and s.access_status = 'active' and not s.dispute_hold and not s.cancel_at_period_end
      order by s.created_at desc limit 1`,
    [userId, rt.livemode],
  );
  if (!row) return null;
  return {
    subscription: row.subscription,
    customer: row.customer,
    monthlyPrice: row.monthly_price,
    yearlyPrice: row.yearly_price,
    yearlyProduct: row.yearly_product,
    amount: Number(row.amount),
    currency: row.currency,
  };
}

const META = 'gamepro_upgrade_price';
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray((v as { data?: unknown } | null)?.data)
    ? (v as { data: Record<string, unknown>[] }).data
    : [];

/**
 * Configuração do portal que só permite ir para este anual. A configuração geral (cancelar, cartão, faturas) fica como
 * está. Uma por preço, achada pelo `metadata`; se não existir, é criada.
 */
async function upgradeConfiguration(stripe: StripeApi, t: YearlyTarget): Promise<string> {
  const found = list(
    await stripe.get('/v1/billing_portal/configurations', { active: true, limit: 100 }),
  ).find((c) => (c.metadata as Record<string, unknown> | null)?.[META] === t.yearlyPrice);
  if (typeof found?.id === 'string') return found.id;
  const created = await stripe.post(
    '/v1/billing_portal/configurations',
    {
      business_profile: { headline: 'GamePro' },
      features: {
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price'],
          proration_behavior: 'always_invoice',
          products: [{ product: t.yearlyProduct, prices: [t.yearlyPrice] }],
        },
      },
      metadata: { [META]: t.yearlyPrice },
    },
    `upgrade-config-${t.yearlyPrice}`,
  );
  if (typeof created.id !== 'string') throw new Error('configuração do portal inesperada');
  return created.id;
}

/** Endereço da tela de confirmação da Stripe. `null`: a pessoa não tem mensal em dia para trocar. */
export async function createYearlyUpgrade(
  db: Db,
  rt: BillingRuntime,
  userId: string,
  locale: Locale,
): Promise<string | null> {
  if (!rt.stripe || rt.stripe.livemode !== rt.livemode) return null;
  const t = await yearlyTarget(db, rt, userId);
  if (!t) return null;
  const sub = await rt.stripe.get(`/v1/subscriptions/${t.subscription}`);
  const item = list(sub.items).find(
    (i) => (i.price as { id?: unknown } | undefined)?.id === t.monthlyPrice,
  );
  if (typeof item?.id !== 'string') return null;
  const back = `${rt.issuer}/account/bonus?lang=${encodeURIComponent(locale)}`;
  const session = await rt.stripe.post('/v1/billing_portal/sessions', {
    customer: t.customer,
    return_url: back,
    locale: STRIPE_LOCALE[locale],
    configuration: await upgradeConfiguration(rt.stripe, t),
    flow_data: {
      type: 'subscription_update_confirm',
      subscription_update_confirm: {
        subscription: t.subscription,
        items: [{ id: item.id, price: t.yearlyPrice, quantity: 1 }],
      },
      after_completion: { type: 'redirect', redirect: { return_url: `${back}&upgraded=1` } },
    },
  });
  const url = typeof session.url === 'string' ? session.url : '';
  if (!url.startsWith('https://billing.stripe.com/')) throw new Error('URL do portal inesperada');
  return url;
}
