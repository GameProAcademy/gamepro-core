/** Bônus do plano anual em /account/bonus (dono, 01/01/2027). */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BONUSES, UI, type Bonus } from '../src/bonus/content.js';
import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { grantRole } from '../src/billing/rbac.js';
import type { Params, StripeApi, StripeObject } from '../src/billing/stripe-api.js';
import { LOCALES } from '../src/identity/users.js';
import {
  Browser,
  location,
  loginSession,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

class UpgradeStripe implements StripeApi {
  readonly livemode = false;
  posts: { path: string; params: Params }[] = [];
  configs: StripeObject[] = [];
  fail = false;
  get(path: string): Promise<StripeObject> {
    if (path === '/v1/billing_portal/configurations')
      return Promise.resolve({ data: this.configs });
    if (path === '/v1/subscriptions/sub_bnmonthly')
      return Promise.resolve({ items: { data: [{ id: 'si_1', price: { id: 'price_bnM' } }] } });
    return Promise.reject(new Error(`GET inesperado ${path}`));
  }
  post(path: string, params: Params): Promise<StripeObject> {
    if (this.fail) return Promise.reject(new Error('Stripe fora do ar'));
    this.posts.push({ path, params });
    if (path === '/v1/billing_portal/configurations') {
      const c = { id: 'bpc_new', metadata: params.metadata };
      this.configs.push(c);
      return Promise.resolve(c);
    }
    return Promise.resolve({ url: 'https://billing.stripe.com/p/session/up' });
  }
  del(): Promise<StripeObject> {
    return Promise.reject(new Error('não usado'));
  }
}

let h: Harness;
const stripe = new UpgradeStripe();
const KEYS = ['yearly', 'monthly', 'late', 'nosub', 'boss'];
const ids: Record<string, string> = {};
const id = (k: string) => ids[k] ?? '';

async function subscribe(k: string, interval: 'month' | 'year', access = 'active') {
  const sub = `sub_bn${k}`;
  const [c] = await h.db.query<{ id: string }>(
    `insert into billing_customers (stripe_customer_id, livemode, user_id, link_status)
     values ($1, false, $2, 'linked') returning id`,
    [`cus_bn${k}`, id(k)],
  );
  await h.db.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status,
        financial_status, access_status, last_event_created)
     values ($1, $2, false, $3, $4, $5, 1)`,
    [
      sub,
      c?.id ?? '',
      access === 'active' ? 'active' : 'past_due',
      access === 'active' ? 'paid' : 'past_due',
      access,
    ],
  );
  await h.db.query(
    `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id, recurring_interval)
     values ($1, $2, 'prod_bn', $3)`,
    [sub, interval === 'year' ? 'price_bnY' : 'price_bnM', interval],
  );
  for (const ent of interval === 'year' ? ['all_access', 'bonus_content'] : ['all_access'])
    await h.db.query(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, starts_at)
       values ($1, 'academy', $2, 'subscription', $3, $4, now() - interval '1 day')`,
      [id(k), ent, sub, access === 'grace' ? 'grace' : 'active'],
    );
}
async function login(k: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginSession(h, b, { email: `bn-${k}@example.com` });
  return b;
}
const text = async (b: Browser, path: string) => (await b.request(path)).text();

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid', loginRateLimit: 1000, stripe });
  resetPaymentModeCache();
  await seedPublicClient(h);
  await h.db.query(
    `insert into billing_products (stripe_product_id, livemode, name, active) values ('prod_bn', false, 'Passe', true)`,
  );
  for (const [price, interval, amount, market, currency] of [
    ['price_bnM', 'month', 1990, 'BR', 'brl'],
    ['price_bnY', 'year', 19990, 'BR', 'brl'],
    ['price_bnYeu', 'year', 14990, 'EU', 'eur'],
  ] as const) {
    await h.db.query(
      `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
          recurring_interval, recurring_interval_count, active, checkout_enabled)
       values ($1, 'prod_bn', false, $2, $3, $4, 1, true, true)`,
      [price, currency, amount, interval],
    );
    await h.db.query(
      `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id, market)
       select $1, false, id, $2 from gamepro_plans where slug = 'passe'`,
      [price, market],
    );
  }
  for (const k of KEYS) ids[k] = await seedUser(h, `bn-${k}@example.com`);
  await grantRole(h.db, id('boss'), 'super_admin', null);
  await h.db.query(`update user_profiles set country = 'BR' where user_id = any($1::uuid[])`, [
    Object.values(ids),
  ]);
  await subscribe('yearly', 'year');
  await subscribe('monthly', 'month');
  await subscribe('late', 'month', 'grace');
});
afterAll(async () => {
  await h?.close();
});

const SAMPLE: Bonus = {
  slug: 'exemplo',
  icon: 'gift',
  title: ['Bônus A', 'Bónus A', 'Bonus A', 'Bono A', 'Bonus A'],
  short: ['resumo', 'resumo', 'summary', 'resumen', 'résumé'],
  body: (l) => `<p>segredo ${l}</p>`,
};
/** Roda com um bônus na lista, que hoje está vazia. */
async function withSample(fn: () => Promise<void>) {
  BONUSES.push(SAMPLE);
  try {
    await fn();
  } finally {
    BONUSES.pop();
  }
}

it('todo texto tem os 5 idiomas', () => {
  for (const t of [...Object.values(UI), ...BONUSES.flatMap((b) => [b.title, b.short])]) {
    expect(t).toHaveLength(5);
    expect(t.every((x) => x.trim().length > 0)).toBe(true);
  }
});

describe('lista vazia', () => {
  it('avisa que os bônus chegam em breve; quem não tem o anual vê também o botão', async () => {
    const y = await login('yearly');
    expect(await text(y, '/account?lang=pt-BR')).toMatch(/href="\/account\/bonus\?lang=pt-BR"/);
    for (const l of LOCALES) {
      const html = await text(y, `/account/bonus?lang=${l}`);
      expect(html).toContain('data-bonus="open"');
      expect(html).toContain('bonus-soon');
      expect(html).not.toContain('data-bonus-cta');
    }
    const m = await text(await login('monthly'), '/account/bonus?lang=pt-BR');
    expect(m).toContain('Os bônus chegam em breve');
    expect(m).toContain('data-bonus-cta');
  });
});

describe('com o anual', () => {
  it('vê o card liberado e abre o bônus no idioma', async () => {
    const b = await login('yearly');
    await withSample(async () => {
      for (const l of LOCALES) {
        expect(await text(b, `/account/bonus?lang=${l}`)).toContain(
          `href="/account/bonus/exemplo?lang=${l}"`,
        );
        expect(await text(b, `/account/bonus/exemplo?lang=${l}`)).toContain(`segredo ${l}`);
      }
      expect((await b.request('/account/bonus/outro')).status).toBe(303);
    });
  });

  it('conta admin também abre', async () => {
    expect(await text(await login('boss'), '/account/bonus')).toContain('data-bonus="open"');
  });
});

describe('migrations 0033 e 0034', () => {
  it('juntas, deixam os direitos do anual como estavam, com histórico', async () => {
    for (const f of ['0033_no_yearly_bonus.sql', '0034_yearly_bonus_back.sql'])
      await h.db.exec(
        await readFile(new URL(`../../../db/migrations/${f}`, import.meta.url), 'utf8'),
      );
    const grants = await h.db.query<{ status: string }>(
      `select status from entitlement_grants where entitlement_key = 'bonus_content'`,
    );
    expect(grants).toEqual([{ status: 'active' }]);
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from entitlement_history where reason like 'migration:003%'`,
    );
    expect(n?.n).toBe(2);
    expect(
      await h.db.query(
        `select 1 from gamepro_plan_entitlements where entitlement_key = 'bonus_content' and not active`,
      ),
    ).toHaveLength(0);
  });
});

describe('sem o anual', () => {
  it('vê o card fechado; o conteúdo não sai do servidor', async () => {
    const b = await login('monthly');
    await withSample(async () => {
      const list = await text(b, '/account/bonus?lang=pt-BR');
      expect(list).toContain('data-bonus="locked"');
      expect(list).toContain('Bônus A');
      expect(list).toContain('Só no anual');
      expect(list).not.toContain('href="/account/bonus/exemplo');
      const r = await b.request('/account/bonus/exemplo');
      expect(r.status).toBe(303);
      expect(location(r)).toContain('/account/bonus?lang=');
    });
  });

  it('mensal: botão para o anual do mesmo mercado, confirmado na Stripe', async () => {
    const b = await login('monthly');
    const list = await text(b, '/account/bonus?lang=pt-BR');
    expect(list).toContain('Mudar para o anual');
    expect(list).toMatch(/199,90/);
    const r = await b.post('/account/bonus/upgrade?lang=pt-BR', {});
    expect(location(r)).toBe('https://billing.stripe.com/p/session/up');
    const session = stripe.posts.at(-1);
    expect(session?.params).toMatchObject({
      customer: 'cus_bnmonthly',
      configuration: 'bpc_new',
      flow_data: {
        type: 'subscription_update_confirm',
        subscription_update_confirm: {
          subscription: 'sub_bnmonthly',
          items: [{ id: 'si_1', price: 'price_bnY', quantity: 1 }],
        },
      },
    });
    // A segunda troca reaproveita a configuração, que só permite o anual.
    const made = () => stripe.posts.filter((x) => x.path.endsWith('/configurations'));
    await b.post('/account/bonus/upgrade', {});
    expect(made()).toHaveLength(1);
    expect(made()[0]?.params).toMatchObject({
      features: {
        subscription_update: { products: [{ product: 'prod_bn', prices: ['price_bnY'] }] },
      },
    });
    expect(await text(b, '/account/bonus?upgraded=1&lang=pt-BR')).toContain('Recebemos sua troca');
    expect(await text(b, '/account/subscription?lang=pt-BR')).toContain(
      'action="/account/bonus/upgrade',
    );
  });

  it('Stripe fora do ar: avisa e não quebra', async () => {
    const b = await login('monthly');
    stripe.fail = true;
    const r = await b.post('/account/bonus/upgrade?lang=pt-BR', {});
    stripe.fail = false;
    expect(r.status).toBe(502);
    expect(await r.text()).toContain('Não foi possível abrir a troca agora');
  });

  it('pagamento pendente vai para a assinatura; sem assinatura vai para o checkout do anual', async () => {
    const late = await text(await login('late'), '/account/bonus?lang=pt-BR');
    expect(late).toContain('Ver minha assinatura');
    expect(late).not.toContain('Mudar para o anual');
    const none = await text(await login('nosub'), '/account/bonus?lang=pt-BR');
    expect(none).toContain('Assinar o anual');
    expect(none).toContain('name="price" value="price_bnY"');
  });

  it('sem login vai para a entrada', async () => {
    const r = await new Browser(h.base).request('/account/bonus');
    expect(location(r)).toContain('/account/login');
  });
});
