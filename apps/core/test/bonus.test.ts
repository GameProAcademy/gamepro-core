/** Bônus do plano anual em /account/bonus (dono, 01/01/2027). */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BONUSES, UI, type Bonus } from '../src/bonus/content.js';
import { sendBonusNotices } from '../src/bonus/notify.js';
import { CALLS_TEXTS } from '../src/bonus/tools/calls.js';
import { BONUS_JS } from '../src/bonus/tools/client.js';
import { CONFIG_TEXTS } from '../src/bonus/tools/config.js';
import { NET_LOGIC } from '../src/bonus/tools/net-logic.js';
import { NET_TEXTS } from '../src/bonus/tools/net.js';
import { PLAN_TEXTS } from '../src/bonus/tools/plan.js';
import { GUIDE_TEXTS } from '../src/bonus/tools/guide.js';
import { SHELL_TEXTS } from '../src/bonus/tools/shared.js';
import { TILT_TEXTS } from '../src/bonus/tools/tilt.js';
import { nextDueAt } from '../src/jobs.js';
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
const KEYS = ['yearly', 'monthly', 'late', 'nosub', 'boss', 'trial'];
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
/** Roda com um bônus de página própria e sem espera na lista. */
async function withSample(fn: () => Promise<void>) {
  BONUSES.push(SAMPLE);
  try {
    await fn();
  } finally {
    BONUSES.pop();
  }
}

it('todo texto tem os 5 idiomas', () => {
  for (const t of [
    ...Object.values(UI),
    ...BONUSES.flatMap((b) => [b.title, b.short]),
    ...PLAN_TEXTS,
    ...CONFIG_TEXTS,
    ...CALLS_TEXTS,
    ...TILT_TEXTS,
    ...NET_TEXTS,
    ...SHELL_TEXTS,
    ...GUIDE_TEXTS,
  ]) {
    expect(t).toHaveLength(5);
    expect(t.every((x) => x.trim().length > 0)).toBe(true);
  }
});

const BUKS = 'https://buks.space/ativar/';
const invoice = (sub: string, n: string, amount: number, days: number, reason: string) =>
  h.db.query(
    `insert into billing_invoices (stripe_invoice_id, customer_id, stripe_subscription_id, livemode, status,
        currency, amount_due, amount_paid, billing_reason, last_event_created)
     select $1, customer_id, $2, false, 'paid', 'brl', $3, $3, $5,
            extract(epoch from now() - make_interval(days => $4))::bigint
       from billing_subscriptions where stripe_subscription_id = $2`,
    [`in_bn${n}`, sub, amount, days, reason],
  );

describe('lista vazia', () => {
  it('avisa que os bônus chegam em breve', async () => {
    const all = BONUSES.splice(0);
    try {
      const b = await login('yearly');
      expect(await text(b, '/account/bonus?lang=pt-BR')).toContain('Os bônus chegam em breve');
    } finally {
      BONUSES.push(...all);
    }
  });
});

describe('Buks Space: 7 dias depois do primeiro pagamento confirmado', () => {
  it('no período grátis espera, com a previsão; a fatura de R$ 0,00 não conta', async () => {
    await subscribe('trial', 'year');
    await h.db.query(
      `update billing_subscriptions set stripe_status = 'trialing', financial_status = 'trial',
          current_period_end = '2031-03-05T12:00:00Z' where stripe_subscription_id = 'sub_bntrial'`,
    );
    await invoice('sub_bntrial', 't0', 0, 30, 'subscription_create');
    const b = await login('trial');
    for (const l of LOCALES) {
      const html = await text(b, `/account/bonus?lang=${l}`);
      expect(html).toContain('is-waiting');
      expect(html).toContain('2031');
      expect(html).not.toContain('buks.space/ativar');
    }
    expect(await text(b, '/account/bonus?lang=pt-BR')).toContain('Abre em 12 de março de 2031');
    expect(location(await b.request('/account/bonus/buks-space'))).toContain('/account/bonus?');
  });

  it('pago há 6 dias espera; há 8 dias abre o link', async () => {
    await h.db.query(
      `update billing_subscriptions set stripe_status = 'active', financial_status = 'paid'
        where stripe_subscription_id = 'sub_bntrial'`,
    );
    await invoice('sub_bntrial', 't1', 19990, 6, 'subscription_cycle');
    const b = await login('trial');
    expect(await text(b, '/account/bonus')).toContain('is-waiting');
    expect(location(await b.request('/account/bonus/buks-space'))).not.toBe(BUKS);
    await h.db.query(
      `update billing_invoices set last_event_created = last_event_created - 2 * 86400
        where stripe_invoice_id = 'in_bnt1'`,
    );
    expect(await text(b, '/account/bonus?lang=pt-BR')).toContain(
      'href="/account/bonus/buks-space?lang=pt-BR" target="_blank"',
    );
    expect(location(await b.request('/account/bonus/buks-space'))).toBe(BUKS);
  });

  it('sem pagamento confirmado espera, mesmo com assinatura antiga', async () => {
    await h.db.query(
      `update billing_subscriptions set created_at = now() - interval '90 days'
        where stripe_subscription_id = 'sub_bnyearly'`,
    );
    const html = await text(await login('yearly'), '/account/bonus?lang=pt-BR');
    expect(html).toContain('is-waiting');
    expect(html).toContain('Abre 7 dias depois do primeiro pagamento confirmado.');
  });

  it('assinante importado, que já pagava, abre pela data da importação', async () => {
    await h.db.query(
      `update billing_subscriptions set origin = 'stripe' where stripe_subscription_id = 'sub_bnyearly'`,
    );
    const b = await login('yearly');
    expect(location(await b.request('/account/bonus/buks-space'))).toBe(BUKS);
  });

  it('conta admin abre sem espera; mensal vê a regra, sem o link', async () => {
    expect(location(await (await login('boss')).request('/account/bonus/buks-space'))).toBe(BUKS);
    const m = await login('monthly');
    const html = await text(m, '/account/bonus?lang=pt-BR');
    expect(html).toContain('30 dias grátis no Buks Space');
    expect(html).toContain('Só no anual');
    expect(html).toContain('data-bonus-cta');
    expect(html).not.toContain('buks.space/ativar');
    expect(location(await m.request('/account/bonus/buks-space'))).not.toBe(BUKS);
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

const TOOLS = [
  'plano-de-treino',
  'kit-de-configuracao',
  'calls-de-bolso',
  'anti-tilt',
  'diagnostico-de-conexao',
];

describe('ferramentas', () => {
  it('toda ferramenta explica o que é, para que serve e como usar, e a página traz isso', async () => {
    const b = await login('boss');
    for (const x of BONUSES.filter((y) => y.body)) {
      expect(x.guide?.steps.length).toBeGreaterThanOrEqual(3);
      const html = await text(b, `/account/bonus/${x.slug}?lang=pt-BR`);
      expect(html).toContain('data-guide ');
      for (const t of ['O que é', 'Para que serve', 'Como usar', x.guide?.what[0] ?? '-'])
        expect(html).toContain(t);
    }
  });

  it('a explicação cita abas e botões com o nome que está na tela', () => {
    const ui = new Set(
      [...PLAN_TEXTS, ...CONFIG_TEXTS, ...CALLS_TEXTS, ...TILT_TEXTS, ...NET_TEXTS].flat(),
    );
    for (const t of GUIDE_TEXTS)
      for (const s of t)
        for (const m of s.matchAll(/“([^”]+)”|« ([^»]+) »/g)) expect(ui).toContain(m[1] ?? m[2]);
  });

  it('abrem nos 5 idiomas, sem script nem estilo inline, com o JavaScript do próprio domínio', async () => {
    const b = await login('boss');
    for (const slug of TOOLS)
      for (const l of LOCALES) {
        const html = await text(b, `/account/bonus/${slug}?lang=${l}`);
        expect(html).toContain('data-tool="');
        expect(html).toMatch(/<script src="\/assets\/bonus\.js\?v=[0-9a-f]{12}" defer>/);
        // Tela própria: nada do GamePro ID além do voltar para a lista.
        expect(html).toMatch(/\/assets\/bonus\.css\?v=[0-9a-f]{12}"/);
        expect(html).not.toMatch(/side-nav|nav-item|lang-select|\/assets\/(id|app)\.(css|js)/);
        expect(html).toContain(`class="back" href="/account/bonus?lang=${l}"`);
        expect(html).not.toMatch(/ style="/);
        const data = /data-t="([^"]*)"/.exec(html)?.[1] ?? '';
        expect(() => {
          JSON.parse(
            data.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&'),
          );
        }).not.toThrow();
      }
    expect((await b.request('/assets/bonus.css')).headers.get('content-type')).toContain(
      'text/css',
    );
    const js = await b.request('/assets/bonus.js');
    expect(js.headers.get('content-type')).toContain('text/javascript');
    expect(await js.text()).toBe(BONUS_JS);
    expect(() => new Function(BONUS_JS)).not.toThrow();
  });

  it('só o diagnóstico de conexão pode falar com gamepro.gg', async () => {
    const b = await login('boss');
    for (const slug of TOOLS) {
      const csp = (await b.request(`/account/bonus/${slug}`)).headers.get(
        'content-security-policy',
      );
      const connect = /connect-src ([^;]+)/.exec(csp ?? '')?.[1];
      expect(connect).toBe(
        slug === 'diagnostico-de-conexao' ? "'self' https://gamepro.gg" : "'self'",
      );
    }
  });

  it('diagnóstico: resume a medida e separa Wi-Fi, provedor, casa e distância', () => {
    interface R {
      ms: number;
      jit: number;
      drops: number;
      edge?: boolean;
    }
    const net = new Function(
      `${NET_LOGIC}; return { sum: netSummary, level: netLevel, find: netFindings };`,
    )() as {
      sum: (v: (number | null)[]) => R | null;
      level: (r: R) => number;
      find: (r: Record<string, R>, link: string, ping: number) => string[];
    };
    const flat = Array.from({ length: 50 }, () => 20);
    expect(net.sum(flat)).toEqual({ ms: 20, jit: 0, drops: 0 });
    // Dois atrasos seguidos são uma travada; uma resposta perdida é outra.
    expect(net.sum([...flat, 300, 280, ...flat, null, ...flat])).toEqual({
      ms: 20,
      jit: 0,
      drops: 2,
    });
    expect(net.sum([20, null, null, null])).toBeNull();
    expect(net.sum([])).toBeNull();

    const good: R = { ms: 20, jit: 2, drops: 0, edge: true };
    const mid: R = { ms: 25, jit: 12, drops: 1, edge: true };
    const bad: R = { ms: 30, jit: 9, drops: 6, edge: true };
    expect([good, mid, bad].map(net.level)).toEqual([0, 1, 2]);
    expect(net.find({}, 'wifi', 0)).toEqual([]);
    expect(net.find({ 'wifi.alone': bad }, 'wifi', 0)).toEqual(['needCable']);
    expect(net.find({ 'wifi.alone': bad, 'cable.alone': good }, 'wifi', 0)).toEqual(['wifi']);
    expect(net.find({ 'wifi.alone': bad, 'cable.alone': bad }, 'wifi', 0)).toEqual(['isp']);
    expect(net.find({ 'wifi.alone': bad, 'cable.alone': mid }, 'wifi', 0)).toEqual(['wifi', 'isp']);
    expect(net.find({ 'cable.alone': mid }, 'cable', 0)).toEqual(['isp']);
    expect(net.find({ 'cable.alone': good }, 'cable', 0)).toEqual(['needBusy']);
    expect(net.find({ 'cable.alone': good, 'cable.busy': good }, 'cable', 0)).toEqual(['fine']);
    expect(
      net.find({ 'cable.alone': good, 'cable.busy': { ...good, ms: 90 } }, 'cable', 0),
    ).toEqual(['house']);
    expect(net.find({ 'cable.alone': good, 'cable.busy': good }, 'cable', 140)).toEqual(['far']);
    // Medida que não foi até o ponto mais próximo não serve para falar de distância.
    expect(net.find({ 'cable.alone': { ...good, edge: false } }, 'cable', 140)).toEqual([
      'needBusy',
    ]);
  });

  it('mensal e quem ainda espera não abrem nenh', async () => {
    const m = await login('monthly');
    for (const slug of TOOLS)
      expect(location(await m.request(`/account/bonus/${slug}`))).toContain('/account/bonus?');
  });
});

describe('e-mail 1 dia depois que o bônus abre', () => {
  const DAY = 86_400_000;
  const SINCE = Date.parse('2027-01-02T09:00:00Z');
  const mails = (k: string) =>
    h.db.query<{ subject: string; text_body: string; locale: string }>(
      `select subject, text_body, locale from email_outbox where user_id = $1 and template = 'bonus_open' order by created_at`,
      [id(k)],
    );
  const ctx = () => ({
    issuer: h.base,
    mail: { transport: 'outbox' as const },
    legacyCustomerEmails: false,
  });
  /** Primeiro pagamento, em milissegundos. */
  const paidAt = (ms: number) =>
    h.db.query(
      `update billing_invoices set last_event_created = $1 where stripe_invoice_id = 'in_bnf1'`,
      [Math.floor(ms / 1000)],
    );

  it('todo bônus diz desde quando existe', () => {
    for (const b of BONUSES) expect(Date.parse(b.since ?? '')).toBe(SINCE);
  });

  it('o bônus abre no 7º dia, mas o aviso espera o 8º; mensal e admin não recebem', async () => {
    ids.fresh = await seedUser(h, 'bn-fresh@example.com');
    await subscribe('fresh', 'year');
    await invoice('sub_bnfresh', 'f1', 19990, 0, 'subscription_cycle');
    // Pago 10 dias depois da publicação: abre em 17, o aviso sai em 18.
    const paid = SINCE + 10 * DAY;
    await paidAt(paid);
    await h.db.query(`update user_profiles set preferred_locale = 'fr' where user_id = $1`, [
      id('fresh'),
    ]);
    await sendBonusNotices(h.db, ctx(), new Date(paid + 8 * DAY - 60_000));
    for (const k of ['fresh', 'monthly', 'boss']) expect(await mails(k)).toHaveLength(0);
    await sendBonusNotices(h.db, ctx(), new Date(paid + 8 * DAY + 1000));
    for (const k of ['monthly', 'boss']) expect(await mails(k)).toHaveLength(0);
    const [m, ...rest] = await mails('fresh');
    expect(rest).toHaveLength(0);
    expect(m?.locale).toBe('fr');
    for (const b of BONUSES) expect(m?.text_body).toContain(b.title[4]);
    expect(m?.text_body).toContain(`${h.base}/account/bonus?lang=fr`);
    await sendBonusNotices(h.db, ctx(), new Date(paid + 9 * DAY));
    expect(await mails('fresh')).toHaveLength(1);
  });

  it('quem já tinha passado do prazo é avisado 1 dia depois da publicação', async () => {
    await h.db.query('delete from bonus_notices where user_id = $1', [id('fresh')]);
    await paidAt(SINCE - 100 * DAY);
    await sendBonusNotices(h.db, ctx(), new Date(SINCE + DAY - 60_000));
    expect(await mails('fresh')).toHaveLength(1);
    await sendBonusNotices(h.db, ctx(), new Date(SINCE + DAY + 1000));
    expect(await mails('fresh')).toHaveLength(2);
  });

  it('bônus novo depois: avisa só dele, e o banco é acordado na hora certa', async () => {
    const since = new Date(Date.now() - DAY / 2).toISOString();
    BONUSES.push({ ...SAMPLE, since });
    try {
      const due = await nextDueAt(h.db, true);
      expect(due?.getTime()).toBeGreaterThan(Date.now());
      expect(due?.getTime()).toBeLessThanOrEqual(Date.parse(since) + DAY + 1000);
      await sendBonusNotices(h.db, ctx(), new Date(Date.parse(since) + DAY + 1000));
    } finally {
      BONUSES.pop();
    }
    const all = await mails('fresh');
    expect(all).toHaveLength(3);
    expect(all[2]?.text_body).toContain('Bonus A');
    expect(all[2]?.text_body).not.toContain('Buks');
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
    expect(grants.length).toBeGreaterThan(0);
    expect(grants.every((g) => g.status === 'active')).toBe(true);
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from entitlement_history where reason like 'migration:003%'`,
    );
    expect(n?.n).toBe(grants.length * 2);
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
