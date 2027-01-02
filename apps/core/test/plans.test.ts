/** Catálogo interno de planos GamePro, recálculo dos direitos e aviso `entitlements.update` às plataformas. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_MODE_PASS_PRODUCT, sellablePrices } from '../src/billing/catalog.js';
import { passState } from '../src/billing/entitlement-events.js';
import { syncSubscriptionGrants } from '../src/billing/entitlements.js';
import { setPlanPlatforms, toggleBenefit, updatePlan } from '../src/billing/plans.js';
import { createClient } from '../src/identity/clients.js';
import { REDIRECT, seedPublicClient, seedUser, startHarness, type Harness } from './harness.js';

let h: Harness;
let userId = '';
let planId = '';

async function grants(): Promise<Record<string, string>> {
  const rows = await h.db.query<{ app_key: string; entitlement_key: string; status: string }>(
    `select app_key, entitlement_key, status from entitlement_grants where user_id = $1`,
    [userId],
  );
  return Object.fromEntries(rows.map((r) => [`${r.app_key}:${r.entitlement_key}`, r.status]));
}

async function lastEvent(clientId: string) {
  const [ev] = await h.db.query<{
    data: {
      gamepro_id: string;
      version: string;
      entitlements: { app: string }[];
      pass?: string | null;
    };
  }>(
    `select data from product_events where client_id = $1 and type = 'entitlements.update'
      order by id desc limit 1`,
    [clientId],
  );
  return ev?.data;
}

async function addSubscription(id: string, price: string, interval: 'month' | 'year') {
  await h.db.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status,
        financial_status, access_status, currency, current_period_end, origin, last_event_created)
     values ($1, (select id from billing_customers where stripe_customer_id = 'cus_planA'), false, 'active',
             'paid', 'active', 'brl', now() + interval '30 days', 'stripe', 1)`,
    [id],
  );
  await h.db.query(
    `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id,
        quantity, recurring_interval, unit_amount, currency)
     values ($1, $2, $3, 1, $4, 1990, 'brl')`,
    [id, price, TEST_MODE_PASS_PRODUCT, interval],
  );
  await h.db.transaction((tx) => syncSubscriptionGrants(tx, id, 'test'));
}

beforeAll(async () => {
  h = await startHarness();
  await seedPublicClient(h, 'cs2pro-web');
  await createClient(
    h.db,
    h.box,
    {
      clientId: 'academy-web',
      applicationKey: 'academy',
      name: 'Academy',
      type: 'public',
      redirectUris: [REDIRECT],
      postLogoutRedirectUris: [],
    },
    { allowLoopback: true },
  );
  await createClient(
    h.db,
    h.box,
    {
      clientId: 'lobby-web',
      applicationKey: 'lobby',
      name: 'Lobby',
      type: 'public',
      redirectUris: [REDIRECT],
      postLogoutRedirectUris: [],
    },
    { allowLoopback: true },
  );
  await h.db.query(
    `update oauth_clients set events_uri = 'http://127.0.0.1:9/events' where client_id in ('cs2pro-web', 'academy-web', 'lobby-web')`,
  );
  userId = await seedUser(h, 'plan@example.com');
  const [plan] = await h.db.query<{ id: string }>(
    `select id from gamepro_plans where slug = 'passe'`,
  );
  planId = plan?.id ?? '';
  await h.db.query(
    `insert into billing_products (stripe_product_id, livemode, name, active) values ($1, false, 'Passe', true)
     on conflict (stripe_product_id) do nothing`,
    [TEST_MODE_PASS_PRODUCT],
  );
  for (const [price, interval] of [
    ['price_planM', 'month'],
    ['price_planY', 'year'],
  ] as const) {
    await h.db.query(
      `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
          recurring_interval, recurring_interval_count, active, checkout_enabled)
       values ($1, $2, false, 'brl', 1990, $3, 1, true, true)`,
      [price, TEST_MODE_PASS_PRODUCT, interval],
    );
    await h.db.query(
      `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id) values ($1, false, $2)`,
      [price, planId],
    );
  }
  await h.db.query(
    `insert into billing_customers (stripe_customer_id, livemode, user_id, link_status)
     values ('cus_planA', false, $1, 'linked')`,
    [userId],
  );
  // Políticas de teste do Passe (como `billing:seed-test-policies`) viram benefícios do plano.
  for (const [app, ent, interval] of [
    ['cs2pro', 'all_access', null],
    ['academy', 'all_access', null],
    ['academy', 'bonus_content', 'year'],
  ] as const) {
    await h.db.query(
      `insert into gamepro_plan_entitlements (plan_id, app_key, entitlement_key, recurring_interval)
       values ($1, $2, $3, $4) on conflict do nothing`,
      [planId, app, ent, interval],
    );
  }
});

afterAll(async () => {
  await h.close();
});

describe('planos GamePro', () => {
  it('situação do Passe: assinatura, liberação e acesso a um produto só', () => {
    const right = (app: string, ...sources: string[]) =>
      ({ app, entitlement: 'all_access', status: 'active', sources, endsAt: null }) as const;
    expect(passState([right('cs2pro', 'subscription'), right('academy', 'subscription')])).toBe(
      'subscriber',
    );
    expect(passState([right('cs2pro', 'admin'), right('academy', 'admin')])).toBe('subscriber');
    expect(passState([right('cs2pro', 'legacy_review'), right('academy', 'legacy_review')])).toBe(
      'access',
    );
    expect(passState([right('cs2pro', 'subscription')])).toBeNull();
    expect(passState([])).toBeNull();
  });

  it('a migração cria o plano "passe" com ID imutável e histórico', async () => {
    expect(planId).toMatch(/^[0-9a-f-]{36}$/);
    const [hist] = await h.db.query<{ action: string }>(
      `select action from gamepro_plan_history where plan_id = $1 order by id limit 1`,
      [planId],
    );
    expect(hist?.action).toBe('plan.created');
  });

  it('assinatura mensal concede as plataformas do plano (sem o bônus do anual) e avisa cada plataforma', async () => {
    await addSubscription('sub_planM', 'price_planM', 'month');
    const g = await grants();
    expect(g['cs2pro:all_access']).toBe('active');
    expect(g['academy:all_access']).toBe('active');
    expect(g['academy:bonus_content']).toBeUndefined();
    const ev = await lastEvent('cs2pro-web');
    expect(ev?.entitlements.map((x) => x.app)).toEqual(['cs2pro']);
    expect(ev?.gamepro_id).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(Number(ev?.version)).toBeGreaterThan(0);
    // O Lobby sabe só que a pessoa assina: nem plano, nem valor, nem fatura.
    const lobby = await lastEvent('lobby-web');
    expect(lobby?.pass).toBe('subscriber');
    expect(Object.keys(lobby ?? {}).sort()).toEqual(['gamepro_id', 'pass', 'version']);
  });

  it('tirar uma plataforma do plano revoga só ela, avisa a plataforma com a foto vazia e registra histórico', async () => {
    const before = await lastEvent('academy-web');
    const r = await setPlanPlatforms(h.db, planId, ['cs2pro'], userId);
    expect(r).toEqual({ changed: true, subscriptions: 1 });
    const g = await grants();
    expect(g['cs2pro:all_access']).toBe('active');
    expect(g['academy:all_access']).toBe('revoked');
    const ev = await lastEvent('academy-web');
    expect(ev?.entitlements).toEqual([]);
    expect((await lastEvent('lobby-web'))?.pass).toBeNull();
    expect(BigInt(ev?.version ?? '0')).toBeGreaterThan(BigInt(before?.version ?? '0'));
    const [hist] = await h.db.query<{ action: string; detail: { removed: string[] } }>(
      `select action, detail from gamepro_plan_history where plan_id = $1 order by id desc limit 1`,
      [planId],
    );
    expect(hist).toEqual({
      action: 'plan.platforms',
      detail: { added: [], removed: ['academy', 'community'] },
    });
  });

  it('pôr a plataforma de volta reativa o acesso; repetir a mesma lista não muda nada', async () => {
    expect(await setPlanPlatforms(h.db, planId, ['cs2pro', 'academy'], userId)).toEqual({
      changed: true,
      subscriptions: 1,
    });
    expect((await grants())['academy:all_access']).toBe('active');
    expect((await lastEvent('lobby-web'))?.pass).toBe('subscriber');
    expect(await setPlanPlatforms(h.db, planId, ['academy', 'cs2pro'], userId)).toEqual({
      changed: false,
      subscriptions: 0,
    });
  });

  it('plataforma desconhecida não entra no plano', async () => {
    const r = await setPlanPlatforms(h.db, planId, ['cs2pro', 'academy', 'nao_existe'], userId);
    expect(r?.changed).toBe(false);
  });

  it('assinatura anual ganha o bônus; desligar o benefício revoga só o bônus', async () => {
    await addSubscription('sub_planY', 'price_planY', 'year');
    expect((await grants())['academy:bonus_content']).toBe('active');
    const [bonus] = await h.db.query<{ id: string }>(
      `select id from gamepro_plan_entitlements where plan_id = $1 and entitlement_key = 'bonus_content'`,
      [planId],
    );
    expect(await toggleBenefit(h.db, planId, bonus?.id ?? '', false, userId)).toBe(true);
    const g = await grants();
    expect(g['academy:bonus_content']).toBe('revoked');
    expect(g['academy:all_access']).toBe('active');
  });

  it('só vende preço ligado a plano ativo; plano inativo sai da venda sem tirar o acesso de quem assina', async () => {
    expect((await sellablePrices(h.db, false)).map((p) => p.plan_slug)).toEqual(['passe', 'passe']);
    await h.db.query(
      `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
          recurring_interval, recurring_interval_count, active, checkout_enabled)
       values ('price_orphan1', $1, false, 'brl', 990, 'month', 1, true, true)`,
      [TEST_MODE_PASS_PRODUCT],
    );
    expect(
      (await sellablePrices(h.db, false)).some((p) => p.stripe_price_id === 'price_orphan1'),
    ).toBe(false);
    expect(
      await updatePlan(
        h.db,
        planId,
        { name: 'Passe GamePro', description: null, status: 'inactive' },
        userId,
      ),
    ).toBe(true);
    expect(await sellablePrices(h.db, false)).toEqual([]);
    expect((await grants())['cs2pro:all_access']).toBe('active');
    await updatePlan(
      h.db,
      planId,
      { name: 'Passe GamePro', description: null, status: 'active' },
      userId,
    );
  });
});
