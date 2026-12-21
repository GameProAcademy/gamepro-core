/**
 * Disputas (achado da auditoria de 21/12/2026): IDs `du_`, disputa que chega já perdida, disputas anteriores ao
 * webhook do Core (reconciliação) e a simulação da migração.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { disputeBlocksNow, type RemoteDispute } from '../src/billing/disputes-sync.js';
import { effectiveEntitlements, syncSubscriptionGrants } from '../src/billing/entitlements.js';
import { planMigration } from '../src/billing/migration.js';
import { applyEvent } from '../src/billing/processor.js';
import { reconcileSubscriptions } from '../src/billing/reconcile.js';
import type { StripeApi, StripeObject } from '../src/billing/stripe-api.js';
import { seedUser, startHarness, type Harness } from './harness.js';

let h: Harness;
const NOW = 1_800_000_000; // segundos
const opts = { graceDays: 7, now: () => new Date(NOW * 1000) };

async function paidSubscription(id: string, customer: string, email: string) {
  const user = await seedUser(h, email);
  await h.db.query(
    `insert into billing_customers (stripe_customer_id, livemode, user_id, link_status) values ($1, false, $2, 'linked')`,
    [customer, user],
  );
  await h.db.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status, financial_status,
        access_status, currency, current_period_end, origin, last_event_created)
     values ($1, (select id from billing_customers where stripe_customer_id = $2), false, 'active', 'paid', 'active',
             'brl', to_timestamp($3), 'stripe', 1)`,
    [id, customer, NOW + 300 * 86400],
  );
  await h.db.query(
    `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id, quantity,
        recurring_interval, unit_amount, currency) values ($1, 'price_dispY', $2, 1, 'year', 19990, 'brl')`,
    [id, TEST_MODE_PASS_PRODUCT],
  );
  await h.db.transaction((tx) => syncSubscriptionGrants(tx, id, 'test'));
  return user;
}

const hold = async (id: string) =>
  (
    await h.db.query<{ dispute_hold: boolean }>(
      'select dispute_hold from billing_subscriptions where stripe_subscription_id = $1',
      [id],
    )
  )[0]?.dispute_hold;

beforeAll(async () => {
  h = await startHarness();
  await h.db.query(
    `insert into billing_products (stripe_product_id, livemode, name, active) values ($1, false, 'Passe', true)
     on conflict (stripe_product_id) do nothing`,
    [TEST_MODE_PASS_PRODUCT],
  );
  await h.db.query(
    `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
        recurring_interval, recurring_interval_count, active) values ('price_dispY', $1, false, 'brl', 19990, 'year', 1, true)`,
    [TEST_MODE_PASS_PRODUCT],
  );
  await h.db.query(
    `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id)
     values ('price_dispY', false, (select id from gamepro_plans where slug = 'passe'))`,
  );
});
afterAll(async () => {
  await h.close();
});

describe('disputas', () => {
  it('regra: disputa aberta ou perdida sobre o período atual retém; período antigo ou ganha não', () => {
    const d = (status: string, coveredUntil: number | null): RemoteDispute => ({
      raw: {} as StripeObject,
      id: 'du_x',
      status,
      charge: 'ch_x',
      paymentIntent: 'pi_x',
      subscription: 'sub_x',
      coveredUntil,
    });
    expect(disputeBlocksNow(d('lost', NOW + 10), NOW)).toBe(true);
    expect(disputeBlocksNow(d('needs_response', NOW + 10), NOW)).toBe(true);
    expect(disputeBlocksNow(d('lost', NOW - 10), NOW)).toBe(false);
    expect(disputeBlocksNow(d('won', NOW + 10), NOW)).toBe(false);
    expect(disputeBlocksNow({ ...d('lost', NOW + 10), subscription: null }, NOW)).toBe(false);
  });

  it('webhook: disputa `du_` que chega já perdida (sem o evento de abertura) retém o acesso', async () => {
    const user = await paidSubscription('sub_disputeA', 'cus_disputeA', 'disp-a@example.com');
    expect(await effectiveEntitlements(h.db, user)).not.toEqual([]);
    await h.db.query(
      `insert into billing_invoices (stripe_invoice_id, customer_id, livemode, stripe_subscription_id, stripe_charge_id,
          status, currency, amount_due, amount_paid, last_event_created)
       values ('in_disputeA', (select id from billing_customers where stripe_customer_id = 'cus_disputeA'), false,
               'sub_disputeA', 'ch_disputeA', 'paid', 'brl', 19990, 19990, 1)`,
    );
    const r = await h.db.transaction((tx) =>
      applyEvent(
        tx,
        {
          id: 'evt_disputeA',
          object: 'event',
          type: 'charge.dispute.closed',
          livemode: false,
          created: NOW,
          data: {
            object: {
              id: 'du_1Afinal',
              charge: 'ch_disputeA',
              status: 'lost',
              currency: 'brl',
              amount: 19990,
              reason: 'product_unacceptable',
            },
          },
        },
        opts,
      ),
    );
    expect(r).toBe('processed');
    expect(await hold('sub_disputeA')).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);
  });

  it('reconciliação: disputa histórica perdida sobre o período atual vai para o espelho e retém o acesso', async () => {
    const user = await paidSubscription('sub_disputeB', 'cus_disputeB', 'disp-b@example.com');
    const pages: Record<string, unknown> = {
      '/v1/subscriptions': { data: [], has_more: false },
      '/v1/customers': { data: [], has_more: false },
      '/v1/disputes': {
        data: [
          {
            id: 'du_1Bhist',
            status: 'lost',
            charge: 'ch_disputeB',
            payment_intent: 'pi_disputeB',
            currency: 'brl',
            amount: 19990,
            reason: 'product_unacceptable',
          },
          // Disputa antiga sobre um período já vencido: não retém.
          {
            id: 'du_1Bold',
            status: 'lost',
            charge: 'ch_disputeOld',
            payment_intent: 'pi_disputeOld',
            currency: 'brl',
            amount: 1990,
          },
        ],
        has_more: false,
      },
    };
    const api: StripeApi = {
      livemode: false,
      async get(path, params) {
        if (path === '/v1/invoice_payments') {
          const pi = (params ?? {})['payment[payment_intent]'];
          return {
            data: [{ invoice: pi === 'pi_disputeB' ? 'in_disputeB' : 'in_disputeOld' }],
          } as StripeObject;
        }
        if (path === '/v1/invoices/in_disputeB')
          return {
            parent: { subscription_details: { subscription: 'sub_disputeB' } },
            lines: { data: [{ period: { end: NOW + 300 * 86400 } }] },
          } as StripeObject;
        if (path === '/v1/invoices/in_disputeOld')
          return {
            parent: { subscription_details: { subscription: 'sub_disputeB' } },
            lines: { data: [{ period: { end: NOW - 86400 } }] },
          } as StripeObject;
        return (pages[path] ?? { data: [], has_more: false }) as StripeObject;
      },
      post: () => Promise.reject(new Error('reconciliação não escreve na Stripe')),
      del: () => Promise.reject(new Error('reconciliação não escreve na Stripe')),
    };
    const r = await reconcileSubscriptions(h.db, api, opts);
    expect(r.details).toContainEqual({
      subscription: 'sub_disputeB',
      field: 'dispute_hold',
      local: 'false',
      stripe: 'lost',
    });
    expect(await hold('sub_disputeB')).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);
    const rows = await h.db.query<{ stripe_dispute_id: string }>(
      `select stripe_dispute_id from billing_disputes where stripe_subscription_id = 'sub_disputeB' order by 1`,
    );
    expect(rows.map((x) => x.stripe_dispute_id)).toEqual(['du_1Bhist', 'du_1Bold']);
  });

  it('simulação: assinatura ativa com disputa perdida no período atual vai para revisão (sem acesso)', async () => {
    const sub = (id: string, customer: string) => ({
      id,
      object: 'subscription',
      customer,
      status: 'active',
      cancel_at_period_end: false,
      currency: 'brl',
      items: {
        data: [
          {
            current_period_end: NOW + 300 * 86400,
            price: {
              id: 'price_dispY',
              product: TEST_MODE_PASS_PRODUCT,
              currency: 'brl',
              unit_amount: 19990,
              recurring: { interval: 'year' },
            },
          },
        ],
      },
    });
    const customers = new Map<string, StripeObject>([
      ['cus_simA', { id: 'cus_simA', email: 'sim-a@example.com' } as StripeObject],
      ['cus_simB', { id: 'cus_simB', email: 'sim-b@example.com' } as StripeObject],
    ]);
    const disputes: RemoteDispute[] = [
      {
        raw: {} as StripeObject,
        id: 'du_sim',
        status: 'lost',
        charge: 'ch_sim',
        paymentIntent: 'pi_sim',
        subscription: 'sub_simA',
        coveredUntil: NOW + 300 * 86400,
      },
    ];
    const { rows } = await planMigration(
      h.db,
      [sub('sub_simA', 'cus_simA'), sub('sub_simB', 'cus_simB')] as unknown as StripeObject[],
      customers,
      disputes,
      NOW,
    );
    const a = rows.find((r) => r.subscription === 'sub_simA');
    const b = rows.find((r) => r.subscription === 'sub_simB');
    expect(a?.action).toBe('review');
    expect(a?.issues).toContain('disputa_no_periodo_atual');
    expect(b?.action).toBe('create_account');
  });
});
