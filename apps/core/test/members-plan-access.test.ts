/** Lista de Membros: filtro pago/gratuito e tags dos produtos em que a pessoa entra (dono, 01/01/2027). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { memberApps } from '../src/admin/member-access.js';
import { paidAccessBlocked } from '../src/billing/access-gate.js';
import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { grantRole } from '../src/billing/rbac.js';
import { appAccessFor } from '../src/identity/app-access.js';
import {
  Browser,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
} from './harness.js';
import type { Harness } from './harness.js';

let h: Harness;
const LIST = '/account/admin/members';
const KEYS = [
  'boss',
  'paid',
  'grace',
  'trial',
  'manual',
  'nopass',
  'ended',
  'denied',
  'gone',
  'blocked',
];
const ids: Record<string, string> = {};
const id = (k: string) => ids[k] ?? '';

async function subscribe(k: string, stripe: string, status: string) {
  const sub = `sub_mpa${k}`;
  const [c] = await h.db.query<{ id: string }>(
    `insert into billing_customers (stripe_customer_id, livemode, user_id, link_status)
     values ($1, false, $2, 'linked') returning id`,
    [`cus_mpa${k}`, id(k)],
  );
  await h.db.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status,
        financial_status, access_status, last_event_created)
     values ($1, $2, false, $3, $4, $5, 1)`,
    [
      sub,
      c?.id ?? '',
      stripe,
      stripe === 'trialing' ? 'trial' : stripe === 'active' ? 'paid' : stripe,
      status === 'expired' ? 'ended' : status,
    ],
  );
  await grant(k, 'subscription', sub, status);
}
async function grant(k: string, source: string, sourceId: string, status: string) {
  for (const app of ['cs2pro', 'academy'])
    await h.db.query(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, starts_at)
       values ($1, $2, 'all_access', $3, $4, $5, now() - interval '1 day')`,
      [id(k), app, source, sourceId, status],
    );
}
const tags = async (k: string) =>
  ((await memberApps(h.db, [id(k)])).get(id(k)) ?? []).map((x) => x.label);

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid', loginRateLimit: 1000 });
  resetPaymentModeCache();
  await seedPublicClient(h);
  for (const k of KEYS) ids[k] = await seedUser(h, `${k}@example.com`);
  await grantRole(h.db, id('boss'), 'super_admin', null);
  await h.db.query(
    `update billing_applications set launch_status = 'enabled', default_access = true where app_key = 'lobby'`,
  );
  await h.db.query(
    `insert into gamepro_plan_entitlements (plan_id, app_key)
     select id, a from gamepro_plans, unnest(array['cs2pro', 'academy']) a where slug = 'passe'
     on conflict do nothing`,
  );
  await subscribe('paid', 'active', 'active');
  await subscribe('grace', 'past_due', 'grace');
  await subscribe('trial', 'trialing', 'active');
  await subscribe('ended', 'canceled', 'expired');
  await grant('manual', 'legacy_review', 'legacy:manual', 'active');
  await grant('denied', 'legacy_review', 'legacy:denied', 'active');
  await grant('gone', 'legacy_review', 'legacy:gone', 'active');
  await grant('blocked', 'legacy_review', 'legacy:blocked', 'active');
  await h.db.query(
    `insert into user_app_access (user_id, app_key, allowed, reason, set_by) values ($1, 'cs2pro', false, 'teste', $2)`,
    [id('denied'), id('boss')],
  );
  await h.db.query(
    `insert into user_product_accounts (user_id, app_key, status) values ($1, 'academy', 'inactive')`,
    [id('gone')],
  );
  await h.db.query(`update users set status = 'suspended' where id = $1`, [id('blocked')]);
});
afterAll(async () => {
  await h?.close();
});

describe('tags de acesso', () => {
  it('mostram onde cada pessoa entra', async () => {
    expect(await tags('paid')).toEqual(['Insights', 'Academy', 'Lobby']);
    expect(await tags('grace')).toEqual(['Insights', 'Academy', 'Lobby']);
    expect(await tags('nopass')).toEqual(['Lobby']);
    expect(await tags('ended')).toEqual(['Lobby']);
    expect(await tags('denied')).toEqual(['Academy', 'Lobby']);
    expect(await tags('gone')).toEqual(['Insights', 'Lobby']);
    expect(await tags('blocked')).toEqual([]);
    expect(await tags('boss')).toEqual(['Insights', 'Academy', 'Lobby']);
    expect((await memberApps(h.db, [])).size).toBe(0);
  });

  it('dizem o mesmo que a decisão do login, com Academy paga, Academy grátis e Pagamento Global desligado', async () => {
    const check = async () => {
      const all = await memberApps(h.db, Object.values(ids));
      for (const k of KEYS.filter((x) => x !== 'blocked'))
        for (const app of ['cs2pro', 'academy', 'lobby']) {
          const enters =
            (await appAccessFor(h.db, id(k), app)).allowed &&
            !(await paidAccessBlocked(h.db, id(k), app));
          expect([k, app, (all.get(id(k)) ?? []).some((x) => x.key === app)]).toEqual([
            k,
            app,
            enters,
          ]);
        }
    };
    await check();
    await h.db.query(`update billing_applications set pricing = 'free' where app_key = 'academy'`);
    expect(await tags('nopass')).toEqual(['Academy', 'Lobby']);
    await check();
    await h.db.query(`update billing_applications set pricing = 'paid' where app_key = 'academy'`);
    await h.db.query(`update billing_settings set value = '"free"' where key = 'payment_mode'`);
    resetPaymentModeCache();
    await check();
    await h.db.query(`update billing_settings set value = '"paid"' where key = 'payment_mode'`);
    resetPaymentModeCache();
  });
});

describe('lista', () => {
  it('filtra pagos, teste grátis e gratuitos; mostra as tags; o CSV leva as duas colunas', async () => {
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'boss@example.com' });
    const list = async (plan: string) => {
      const html = await (await b.request(`${LIST}?plan=${plan}&lang=pt-BR`)).text();
      return KEYS.filter((k) => html.includes(`${k}@example.com`)).sort();
    };
    expect(await list('paid')).toEqual(['grace', 'paid']);
    expect(await list('trial')).toEqual(['trial']);
    expect(await list('free')).toEqual(
      ['blocked', 'boss', 'denied', 'ended', 'gone', 'manual', 'nopass'].sort(),
    );
    expect(await list('all')).toHaveLength(KEYS.length);
    const html = await (await b.request(`${LIST}?q=paid@example.com&lang=pt-BR`)).text();
    for (const [key, label] of [
      ['cs2pro', 'Insights'],
      ['academy', 'Academy'],
      ['lobby', 'Lobby'],
    ])
      expect(html).toContain(`<span class="badge badge-app-${key}">${label}</span>`);
    expect(html).toContain('id="f-plan"');
    const csv = await (await b.request(`${LIST}.csv?plan=paid`)).text();
    expect(csv).toContain('pagamento');
    expect(csv).toMatch(/paid@example\.com.*pago.*Insights, Academy, Lobby/);
    expect(csv).not.toContain('nopass@example.com');
  });
});
