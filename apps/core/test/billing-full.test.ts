import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTestModePolicies, TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { storeEvent, stripeEventSchema, type StripeEvent } from '../src/billing/events.js';
import { effectiveEntitlements } from '../src/billing/entitlements.js';
import { toCsv } from '../src/billing/metrics.js';
import { processPendingEvents } from '../src/billing/processor.js';
import {
  encodeForm,
  type Params,
  type StripeApi,
  type StripeObject,
} from '../src/billing/stripe-api.js';
import { createClient } from '../src/identity/clients.js';
import { LOCALES } from '../src/identity/users.js';
import {
  BILLING_TEMPLATES,
  formatMoney,
  renderBillingEmail,
} from '../src/mail/billing-templates.js';
import { EMAIL_BRAND } from '../src/mail/brand.js';
import {
  authorizeUrl,
  Browser,
  location,
  loginSession,
  PASSWORD,
  pkcePair,
  REDIRECT,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

// ───────────── Dublê da Stripe: registra chamadas, responde como a API ─────────────
interface Call {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  params?: Params;
  key?: string;
}
class FakeStripe implements StripeApi {
  readonly livemode = false;
  calls: Call[] = [];
  subscriptions: StripeObject[] = [];
  customers: StripeObject[] = [];
  products: StripeObject[] = [
    {
      id: TEST_MODE_PASS_PRODUCT,
      object: 'product',
      name: 'Passe CS2 PRO',
      active: true,
      livemode: false,
    },
  ];
  prices: StripeObject[] = [
    {
      id: 'price_brlMonth',
      object: 'price',
      product: TEST_MODE_PASS_PRODUCT,
      currency: 'brl',
      unit_amount: 1990,
      active: true,
      livemode: false,
      recurring: { interval: 'month', interval_count: 1 },
    },
    {
      id: 'price_eurYear',
      object: 'price',
      product: TEST_MODE_PASS_PRODUCT,
      currency: 'eur',
      unit_amount: 14990,
      active: true,
      livemode: false,
      recurring: { interval: 'year', interval_count: 1 },
    },
  ];
  get(path: string, params?: Params): Promise<StripeObject> {
    this.calls.push({ method: 'GET', path, params });
    const list = (data: StripeObject[]) =>
      Promise.resolve({ object: 'list', data, has_more: false });
    if (path === '/v1/products') return list(this.products);
    if (path === '/v1/prices') return list(this.prices);
    if (path === '/v1/subscriptions') return list(this.subscriptions);
    if (path === '/v1/customers') return list(this.customers);
    if (path === '/v1/disputes') return list([]);
    return Promise.reject(new Error(`GET inesperado ${path}`));
  }
  post(path: string, params: Params, key?: string): Promise<StripeObject> {
    this.calls.push({ method: 'POST', path, params, key });
    const n = this.calls.length;
    if (path === '/v1/checkout/sessions')
      return Promise.resolve({
        id: `cs_test_${n}`,
        url: `https://checkout.stripe.com/c/pay/cs_test_${n}`,
      });
    if (path === '/v1/billing_portal/sessions')
      return Promise.resolve({
        id: `bps_${n}`,
        url: `https://billing.stripe.com/p/session/test_${n}`,
      });
    if (path === '/v1/refunds') return Promise.resolve({ id: `re_fake${n}`, status: 'succeeded' });
    if (path === '/v1/coupons') return Promise.resolve({ id: `coupon${n}` });
    if (path === '/v1/promotion_codes') return Promise.resolve({ id: `promo_fake${n}` });
    if (path.startsWith('/v1/promotion_codes/'))
      return Promise.resolve({ id: path.split('/').at(-1) });
    if (path.startsWith('/v1/subscriptions/')) {
      const sub = this.subscriptions.find((s) => s.id === path.split('/').at(-1));
      if (!sub) return Promise.reject(new Error('no such subscription'));
      Object.assign(sub, { cancel_at_period_end: params.cancel_at_period_end });
      return Promise.resolve(sub);
    }
    return Promise.reject(new Error(`POST inesperado ${path}`));
  }
  del(path: string): Promise<StripeObject> {
    this.calls.push({ method: 'DELETE', path });
    return Promise.reject(new Error('não usado'));
  }
  writes() {
    return this.calls.filter((c) => c.method !== 'GET');
  }
}

// ───────────── Utilidades ─────────────
let h: Harness;
const stripe = new FakeStripe();
let seq = 0;
const NOW = () => Math.floor(Date.now() / 1000);

function event(type: string, object: Record<string, unknown>, created = NOW()): StripeEvent {
  seq += 1;
  return stripeEventSchema.parse({
    id: `evt_full${seq}x${created}`,
    object: 'event',
    type,
    livemode: false,
    created,
    data: { object },
  });
}
async function feed(events: StripeEvent[]) {
  for (const ev of events) await storeEvent(h.db, ev);
  return processPendingEvents(h.db, {
    graceDays: 7,
    ctx: { issuer: h.base, mail: { transport: 'outbox' }, legacyCustomerEmails: false },
  });
}
function sub(id: string, customer: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    object: 'subscription',
    customer,
    status,
    currency: 'brl',
    cancel_at_period_end: false,
    current_period_end: NOW() + 30 * 86_400,
    metadata: { gamepro_origin: 'core' },
    items: {
      data: [
        {
          price: {
            id: 'price_brlMonth',
            product: TEST_MODE_PASS_PRODUCT,
            unit_amount: 1990,
            currency: 'brl',
            recurring: { interval: 'month' },
          },
          quantity: 1,
        },
      ],
    },
    ...extra,
  };
}
async function lastMail(email: string, template: string) {
  const [row] = await h.db.query<{ text_body: string; subject: string; html: string }>(
    `select text_body, subject, html from email_outbox where lower(to_address) = lower($1) and template = $2
      order by created_at desc limit 1`,
    [email, template],
  );
  return row;
}
async function userId(email: string): Promise<string> {
  const [u] = await h.db.query<{ user_id: string }>(
    'select user_id from user_emails where email_normalized = lower($1)',
    [email],
  );
  return u?.user_id ?? '';
}

/** Login completo COM MFA (amr pwd+otp), como o Admin exige. Reaproveita a sessão (limite de códigos). */
const mfaSessions = new Map<string, Browser>();
async function mfaBrowser(email: string): Promise<Browser> {
  const cached = mfaSessions.get(email);
  if (cached) return cached;
  const b = await mfaLogin(email);
  mfaSessions.set(email, b);
  return b;
}
async function mfaLogin(email: string): Promise<Browser> {
  await h.db.query(
    `update user_emails set verified_at = now() where email_normalized = lower($1)`,
    [email],
  );
  await h.db.query(
    `update users set mfa_email_enabled = true where id = (select user_id from user_emails where email_normalized = lower($1))`,
    [email],
  );
  const b = new Browser(h.base);
  const loc = location(
    await b.request(
      authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
    ),
  );
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await b.request(loc);
  const res = await b.post(`/interaction/${uid}/login`, { email, password: PASSWORD });
  expect(location(res)).toBe(`/interaction/${uid}/mfa`);
  const mail = await lastMail(email, 'mfa_code');
  const m = /\b(\d{3}) (\d{3})\b/.exec(mail?.text_body ?? '');
  let next = location(await b.post(`/interaction/${uid}/mfa`, { code: `${m?.[1]}${m?.[2]}` }));
  for (let i = 0; i < 8 && !next.startsWith(REDIRECT); i++) {
    const r = await b.request(next);
    if (r.status !== 303) break;
    next = location(r);
  }
  return b;
}
async function plainBrowser(email: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginSession(h, b, { email });
  return b;
}
async function csrfOf(b: Browser, path: string): Promise<string> {
  const html = await (await b.request(path)).text();
  const m = /name="_csrf" value="([^"]+)"/.exec(html);
  if (!m?.[1]) throw new Error(`sem csrf em ${path}`);
  return m[1];
}
async function grant(email: string, role: string) {
  await h.db.query(`insert into admin_role_assignments (user_id, role) values ($1, $2)`, [
    await userId(email),
    role,
  ]);
}

beforeAll(async () => {
  h = await startHarness({
    paymentMode: 'paid',
    loginRateLimit: 1000,
    forgotRateLimit: 1000,
    linkRateLimit: 1000,
    stripe,
    legacyImport: true,
  });
  await seedPublicClient(h);
  await seedTestModePolicies(h.db, 'test');
  await seedUser(h, 'root@example.com');
  await grant('root@example.com', 'super_admin');
});
afterAll(async () => {
  await h?.close();
});

describe('e-mails de cobrança', () => {
  it('24 templates × 5 idiomas: layout do CS2 PRO com o logo HUB ID, texto escapado e sem lacunas', () => {
    expect(BILLING_TEMPLATES).toHaveLength(24);
    for (const name of BILLING_TEMPLATES) {
      for (const locale of LOCALES) {
        const r = renderBillingEmail(name, locale, {
          name: '<b>Ana</b>',
          plan: 'Passe CS2 PRO',
          amount: formatMoney(1990, 'brl', locale),
          date: '1 jan 2027',
          url: 'https://id.gamepro.gg/account/subscription',
        });
        expect(r.subject.length).toBeGreaterThan(5);
        expect(r.html).toContain(EMAIL_BRAND.logoUrl);
        expect(r.html).toContain(`lang="${locale}"`);
        expect(r.html).not.toContain('<b>Ana</b>');
        expect(r.html).not.toMatch(/undefined|\{\w+\}/);
        expect(r.text).not.toMatch(/undefined/);
      }
    }
    expect(formatMoney(1990, 'brl', 'pt-BR')).toMatch(/R\$\s?19,90/);
    expect(formatMoney(119900, 'mxn', 'es')).toContain('1199');
  });
  it('link que não é http(s) nunca vira botão', () => {
    const r = renderBillingEmail('billing_payment_failed', 'en', { url: 'javascript:alert(1)' });
    expect(r.html).not.toContain('javascript:');
  });
});

describe('codificação e CSV', () => {
  it('form-encoding no formato da Stripe', () => {
    expect(
      new URLSearchParams(
        encodeForm({ a: 1, b: { c: 'x' }, d: [{ e: 'y' }], f: undefined }),
      ).toString(),
    ).toBe('a=1&b%5Bc%5D=x&d%5B0%5D%5Be%5D=y');
  });
  it('CSV neutraliza fórmulas e escapa aspas', () => {
    expect(toCsv(['a'], [['=SUM(A1)'], ['x,"y"'], [null]])).toBe(`a\n'=SUM(A1)\n"x,""y"""\n\n`);
  });
});

describe('Admin: RBAC e MFA opcional', () => {
  it('sem sessão redireciona; sem papel 403; papel sem MFA entra (com aviso); MFA ativa exige sessão com código', async () => {
    const anon = await new Browser(h.base).request('/admin/subscriptions');
    expect(anon.status).toBe(303);
    await seedUser(h, 'norole@example.com');
    expect(
      (await (await plainBrowser('norole@example.com')).request('/admin/subscriptions')).status,
    ).toBe(403);
    await seedUser(h, 'nomfa@example.com');
    await grant('nomfa@example.com', 'billing_admin');
    const nomfaBrowser = await plainBrowser('nomfa@example.com');
    const nomfa = await nomfaBrowser.request('/admin/subscriptions');
    expect(nomfa.status).toBe(200);
    expect(await nomfa.text()).toContain('Verificação em duas etapas desligada');
    // A segurança da conta fica num lugar só: o endereço antigo do Admin leva para /account/security.
    const sec = await nomfaBrowser.request('/admin/subscriptions/security');
    expect(sec.status).toBe(303);
    expect(location(sec)).toBe('/account/security');
    // Ativou a MFA depois de abrir a sessão: o Admin exige entrar de novo com o código.
    await h.db.query(
      `update users set mfa_email_enabled = true where id = (select user_id from user_emails where email_normalized = 'nomfa@example.com')`,
    );
    const stale = await nomfaBrowser.request('/admin/subscriptions');
    expect(stale.status).toBe(403);
    expect(await stale.text()).toContain('entre de novo usando o código');
    const root = await mfaBrowser('root@example.com');
    const ok = await root.request('/admin/subscriptions');
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('TESTE');
    const [denied] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'admin.access' and outcome = 'denied'`,
    );
    expect(denied?.n).toBeGreaterThanOrEqual(2);
  });

  it('POST sem token anti-CSRF ou de outra origem é recusado; papel errado não acessa a página', async () => {
    const root = await mfaBrowser('root@example.com');
    expect((await root.post('/admin/subscriptions/catalog/sync', {})).status).toBe(403);
    const csrf = await csrfOf(root, '/admin/subscriptions/catalog');
    const evil = await root.request('/admin/subscriptions/catalog/sync', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://evil.example',
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    expect(evil.status).toBe(403);
    await seedUser(h, 'support@example.com');
    await grant('support@example.com', 'billing_support');
    const support = await mfaBrowser('support@example.com');
    expect((await support.request('/admin/subscriptions/finance')).status).toBe(403);
    expect((await support.request('/admin/subscriptions/customers')).status).toBe(200);
  });
});

describe('catálogo, checkout, portal e conta automática', () => {
  it('sincroniza o catálogo e só vende preços liberados pelo Admin', async () => {
    const root = await mfaBrowser('root@example.com');
    let csrf = await csrfOf(root, '/admin/subscriptions/catalog');
    const sync = await root.post('/admin/subscriptions/catalog/sync', { _csrf: csrf });
    expect(location(sync)).toContain('ok=');
    const [n] = await h.db.query<{ n: number }>('select count(*)::int as n from billing_prices');
    expect(n?.n).toBe(2);
    csrf = await csrfOf(root, '/admin/subscriptions/catalog');
    await root.post('/admin/subscriptions/catalog/prices/price_brlMonth', {
      _csrf: csrf,
      enabled: 'true',
    });
    const [p] = await h.db.query<{ checkout_enabled: boolean }>(
      `select checkout_enabled from billing_prices where stripe_price_id = 'price_brlMonth'`,
    );
    expect(p?.checkout_enabled).toBe(true);
    expect(stripe.writes()).toHaveLength(0); // sincronizar nunca escreve na Stripe
  });

  it('checkout pelo servidor: preço da lista fechada, referência do GamePro ID, idempotência; preço não liberado recusado', async () => {
    await seedUser(h, 'buyer@example.com');
    const b = await plainBrowser('buyer@example.com');
    const before = stripe.calls.length;
    expect(
      (await b.post('/account/subscription/checkout', { price: 'price_eurYear' })).status,
    ).toBe(400);
    expect(
      (await b.post('/account/subscription/checkout', { price: 'price_inventado' })).status,
    ).toBe(400);
    expect(stripe.calls.length).toBe(before);
    const res = await b.post('/account/subscription/checkout', {
      price: 'price_brlMonth',
      amount: '1',
    });
    expect(res.status).toBe(303);
    expect(location(res)).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const call = stripe.calls.at(-1);
    expect(call?.path).toBe('/v1/checkout/sessions');
    expect(call?.key).toMatch(/^checkout-[0-9a-f]{64}$/);
    const params = call?.params as Record<string, unknown>;
    expect(params.line_items).toEqual([{ price: 'price_brlMonth', quantity: 1 }]);
    expect(params.client_reference_id).toBe(await userId('buyer@example.com'));
    expect(params.customer_email).toBe('buyer@example.com');
    expect(JSON.stringify(params)).not.toContain('unit_amount');
    expect((params.subscription_data as Record<string, unknown>).trial_period_days).toBeUndefined();
  });

  it('trial vem só da configuração do Admin (desligado por padrão)', async () => {
    const root = await mfaBrowser('root@example.com');
    let csrf = await csrfOf(root, '/admin/subscriptions/settings');
    const offer = async () =>
      (await (await fetch(`${h.base}/offer.json`)).json()) as { trial_days: number };
    const settings = async () =>
      (
        await root.request('/admin/subscriptions/settings', { headers: { accept: 'text/html' } })
      ).text();
    expect(await settings()).toContain('data-trial-switch="off"');
    expect(await offer()).toEqual({ trial_days: 0 });
    await root.post('/admin/subscriptions/settings/trial', {
      _csrf: csrf,
      trial: 'on',
      trial_days: '0',
    });
    expect(await offer()).toEqual({ trial_days: 0 });
    await root.post('/admin/subscriptions/settings/trial', {
      _csrf: csrf,
      trial: 'on',
      trial_days: '7',
    });
    expect(await offer()).toEqual({ trial_days: 7 });
    expect(await settings()).toContain('data-trial-switch="on"');
    // Com o pagamento desligado, a chave some, não pode ser ligada e a oferta não aparece.
    const pay = (v: 'free' | 'paid') =>
      h.db.query(`update billing_settings set value = $1::jsonb where key = 'payment_mode'`, [
        JSON.stringify(v),
      ]);
    await pay('free');
    resetPaymentModeCache();
    expect(await settings()).not.toContain('data-trial-switch');
    expect(await offer()).toEqual({ trial_days: 0 });
    await root.post('/admin/subscriptions/settings/trial', { _csrf: csrf, trial: 'off' });
    await pay('paid');
    resetPaymentModeCache();
    expect(await offer()).toEqual({ trial_days: 7 });
    await seedUser(h, 'trial@example.com');
    const b = await plainBrowser('trial@example.com');
    await b.post('/account/subscription/checkout', { price: 'price_brlMonth' });
    const params = stripe.calls.at(-1)?.params as {
      subscription_data: { trial_period_days?: number };
    };
    expect(params.subscription_data.trial_period_days).toBe(7);
    expect(params).toMatchObject({
      payment_method_collection: 'always',
      subscription_data: { trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } },
    });
    expect(JSON.stringify(params)).toContain('checkout=trial');
    csrf = await csrfOf(root, '/admin/subscriptions/settings');
    await root.post('/admin/subscriptions/settings/trial', { _csrf: csrf, trial: 'off' });
    expect(await offer()).toEqual({ trial_days: 0 });
  });

  it('pagamento confirmado sem GamePro ID cria a conta, concede o acesso e manda o link de senha; senha definida permite entrar', async () => {
    await feed([
      event('customer.subscription.created', sub('sub_new1', 'cus_new1', 'active')),
      event('checkout.session.completed', {
        id: 'cs_test_guest1',
        object: 'checkout.session',
        mode: 'subscription',
        customer: 'cus_new1',
        subscription: 'sub_new1',
        client_reference_id: null,
        metadata: { gamepro_locale: 'es' },
        customer_details: { email: 'Nuevo@Example.com', name: 'Nuevo Jugador' },
      }),
    ]);
    const id = await userId('nuevo@example.com');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await effectiveEntitlements(h.db, id)).map((e) => e.app)).toEqual([
      'academy',
      'community',
      'cs2pro',
    ]);
    const [link] = await h.db.query<{ method: string }>(
      `select l.method from billing_customer_links l join billing_customers c on c.id = l.customer_id
        where c.stripe_customer_id = 'cus_new1'`,
    );
    expect(link?.method).toBe('auto_created');
    const mail = await lastMail('Nuevo@Example.com', 'billing_account_created');
    expect(mail?.subject).toContain('GamePro');
    // Boas-vindas: link de acesso de uso único (/welcome) + link para definir a senha.
    const welcome = /\/welcome\?token=([A-Za-z0-9_-]{43})/.exec(mail?.text_body ?? '')?.[1] ?? '';
    const token =
      /\/account\/password\/reset\?token=([A-Za-z0-9_-]{43})/.exec(mail?.text_body ?? '')?.[1] ??
      '';
    expect(welcome).not.toBe('');
    expect(mail?.text_body).toContain('CS2 INSIGHTS');
    // GET não consome (scanners de e-mail): abre duas vezes e o link continua valendo.
    const wb = new Browser(h.base);
    expect((await wb.request(`/welcome?token=${welcome}`)).status).toBe(200);
    expect((await wb.request(`/welcome?token=${welcome}`)).status).toBe(200);
    let res = await wb.post('/welcome', { token: welcome });
    expect(res.status).toBe(303);
    for (let i = 0; i < 10 && res.status >= 300 && res.status < 400; i++)
      res = await wb.request(location(res));
    const panel = await (await wb.request('/account/subscription')).text();
    expect(panel).toContain('CS2 INSIGHTS');
    // Uso único: outro navegador com o mesmo link não entra.
    expect(
      (await new Browser(h.base).request(`/welcome?token=${welcome}`)).status,
    ).toBeGreaterThanOrEqual(400);
    const anon = new Browser(h.base);
    expect(
      (await anon.post('/account/password/reset', { token, password: 'nova senha segura 123' }))
        .status,
    ).toBe(200);
    const b = new Browser(h.base);
    await loginSession(h, b, { email: 'nuevo@example.com', password: 'nova senha segura 123' });
    const page = await (await b.request('/account/subscription')).text();
    expect(page).toContain('CS2 INSIGHTS');
    expect(await lastMail('nuevo@example.com', 'billing_subscription_started')).toBeDefined();
  });

  it('e-mail que já tem conta: nada é vinculado sozinho; só o dono logado confirma pelo link', async () => {
    await seedUser(h, 'owner@example.com');
    await seedUser(h, 'intruder@example.com');
    await feed([
      event('customer.subscription.created', sub('sub_claim', 'cus_claim', 'active')),
      event('checkout.session.completed', {
        id: 'cs_test_claim',
        object: 'checkout.session',
        mode: 'subscription',
        customer: 'cus_claim',
        subscription: 'sub_claim',
        customer_details: { email: 'owner@example.com' },
      }),
    ]);
    const owner = await userId('owner@example.com');
    expect(await effectiveEntitlements(h.db, owner)).toEqual([]);
    const mail = await lastMail('owner@example.com', 'billing_claim_subscription');
    const token = /token=([A-Za-z0-9_-]{43})/.exec(mail?.text_body ?? '')?.[1] ?? '';
    const intruder = await plainBrowser('intruder@example.com');
    expect((await intruder.request(`/account/subscription/claim?token=${token}`)).status).toBe(400);
    const ob = await plainBrowser('owner@example.com');
    const ok = await ob.request(`/account/subscription/claim?token=${token}`);
    expect(ok.status).toBe(200);
    expect(await effectiveEntitlements(h.db, owner)).toHaveLength(3);
    expect((await ob.request(`/account/subscription/claim?token=${token}`)).status).toBe(400); // uso único
  });

  it('já assinante não abre outro checkout do mesmo produto; portal abre na Stripe', async () => {
    const b = await plainBrowser('owner@example.com');
    expect(
      (await b.post('/account/subscription/checkout', { price: 'price_brlMonth' })).status,
    ).toBe(409);
    const portal = await b.post('/account/subscription/portal', {});
    expect(location(portal)).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect((stripe.calls.at(-1)?.params as { customer: string }).customer).toBe('cus_claim');
  });

  it('visitante assina pela página pública sem referência (conta criada só após pagamento)', async () => {
    const page = await new Browser(h.base).request('/subscribe?lang=fr');
    expect(page.status).toBe(200);
    // O navegador bloqueia o redirect do formulário para a Stripe se a CSP não liberar o destino.
    const csp = page.headers.get('content-security-policy') ?? '';
    expect(csp).toMatch(
      /form-action 'self'[^;]* https:\/\/checkout\.stripe\.com https:\/\/billing\.stripe\.com/,
    );
    expect(
      (await new Browser(h.base).request('/account')).headers.get('content-security-policy'),
    ).not.toContain('stripe.com');
    expect(await page.text()).toContain('price_brlMonth');
    const res = await new Browser(h.base).post('/subscribe?lang=fr', { price: 'price_brlMonth' });
    expect(location(res)).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const params = stripe.calls.at(-1)?.params as Record<string, unknown>;
    expect(params.client_reference_id).toBeUndefined();
    expect(params.locale).toBe('fr');
  });

  it('Referrer-Policy no-referrer: navegador manda Origin null no POST do próprio site — aceito só com Sec-Fetch-Site same-origin', async () => {
    const post = (headers: Record<string, string>) =>
      fetch(`${h.base}/subscribe`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
        body: 'price=price_brlMonth',
      });
    const same = await post({ origin: 'null', 'sec-fetch-site': 'same-origin' });
    expect(same.status).toBe(303);
    expect(location(same)).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect((await post({ origin: 'null', 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post({ origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('disputas, reembolsos, reconciliação, cupons', () => {
  it('disputa aberta suspende só a assinatura afetada; concessão independente continua; revisão restaura', async () => {
    const owner = await userId('owner@example.com');
    await h.db.query(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status)
       values ($1, 'academy', 'course_x', 'manual', 'courtesy-1', 'active')`,
      [owner],
    );
    await feed([
      event('invoice.paid', {
        id: 'in_claim1',
        customer: 'cus_claim',
        subscription: 'sub_claim',
        status: 'paid',
        currency: 'brl',
        amount_due: 1990,
        amount_paid: 1990,
        charge: 'ch_claim1',
        payment_intent: 'pi_claim1',
        hosted_invoice_url: 'https://invoice.stripe.com/i/test',
      }),
      event('charge.dispute.created', {
        id: 'dp_claim1',
        charge: 'ch_claim1',
        payment_intent: 'pi_claim1',
        status: 'needs_response',
        currency: 'brl',
        amount: 1990,
        reason: 'fraudulent',
      }),
    ]);
    const ents = await effectiveEntitlements(h.db, owner);
    expect(ents.map((e) => `${e.app}:${e.entitlement}`)).toEqual(['academy:course_x']);
    expect(await lastMail('root@example.com', 'billing_admin_dispute_alert')).toBeDefined();
    expect(await lastMail('owner@example.com', 'billing_dispute_access_paused')).toBeDefined();
    const root = await mfaBrowser('root@example.com');
    const csrf = await csrfOf(root, '/admin/subscriptions/disputes');
    expect(
      location(
        await root.post('/admin/subscriptions/disputes/dp_claim1/restore', {
          _csrf: csrf,
          note: 'curto',
        }),
      ),
    ).toContain('err=');
    await root.post('/admin/subscriptions/disputes/dp_claim1/restore', {
      _csrf: csrf,
      note: 'cliente comprovou a compra',
    });
    expect(await effectiveEntitlements(h.db, owner)).toHaveLength(4);
  });

  it('reembolso só com papel, justificativa e saldo; vai à Stripe com idempotência e fica auditado', async () => {
    const root = await mfaBrowser('root@example.com');
    let csrf = await csrfOf(root, '/admin/subscriptions/finance');
    expect(
      location(
        await root.post('/admin/subscriptions/invoices/in_claim1/refund', {
          _csrf: csrf,
          amount: '500',
          justification: 'x',
        }),
      ),
    ).toContain('err=');
    expect(
      location(
        await root.post('/admin/subscriptions/invoices/in_claim1/refund', {
          _csrf: csrf,
          amount: '99999',
          justification: 'cliente pediu reembolso parcial',
        }),
      ),
    ).toContain('err=');
    const ok = await root.post('/admin/subscriptions/invoices/in_claim1/refund', {
      _csrf: csrf,
      amount: '500',
      justification: 'cliente pediu reembolso parcial',
    });
    expect(location(ok)).toContain('ok=');
    const call = stripe.calls.at(-1);
    expect(call?.path).toBe('/v1/refunds');
    expect(call?.params).toMatchObject({ payment_intent: 'pi_claim1', amount: 500 });
    expect(call?.key).toMatch(/^refund-/);
    const [audited] = await h.db.query<{ metadata: { justification: string } }>(
      `select metadata from audit_logs where action = 'billing.refund' and outcome = 'success' order by id desc limit 1`,
    );
    expect(audited?.metadata.justification).toBe('cliente pediu reembolso parcial');
    // saldo restante: 1490
    csrf = await csrfOf(root, '/admin/subscriptions/finance');
    expect(
      location(
        await root.post('/admin/subscriptions/invoices/in_claim1/refund', {
          _csrf: csrf,
          amount: '1491',
          justification: 'segundo reembolso indevido',
        }),
      ),
    ).toContain('err=');
    // nenhum reembolso automático: nenhum evento cria refund na Stripe
    expect(stripe.calls.filter((c) => c.path === '/v1/refunds')).toHaveLength(1);
  });

  it('reconciliação corrige divergência e não escreve na Stripe', async () => {
    stripe.subscriptions = [sub('sub_claim', 'cus_claim', 'canceled', { canceled_at: NOW() })];
    const writes = stripe.writes().length;
    const root = await mfaBrowser('root@example.com');
    const csrf = await csrfOf(root, '/admin/subscriptions/reconcile');
    expect(location(await root.post('/admin/subscriptions/reconcile', { _csrf: csrf }))).toContain(
      'ok=',
    );
    const [s] = await h.db.query<{ stripe_status: string }>(
      `select stripe_status from billing_subscriptions where stripe_subscription_id = 'sub_claim'`,
    );
    expect(s?.stripe_status).toBe('canceled');
    const [run] = await h.db.query<{ drift: number; status: string }>(
      'select drift, status from billing_reconciliation_runs order by id desc limit 1',
    );
    expect(run).toEqual({ drift: 1, status: 'succeeded' });
    expect(stripe.writes().length).toBe(writes);
  });

  it('cupom + promo code criados na Stripe pelo Admin e espelhados localmente', async () => {
    const root = await mfaBrowser('root@example.com');
    const csrf = await csrfOf(root, '/admin/subscriptions/coupons');
    const res = await root.post('/admin/subscriptions/coupons', {
      _csrf: csrf,
      name: 'Black Friday',
      kind: 'percent',
      value: '20',
      duration: 'repeating',
      months: '3',
      max: '100',
      code: 'BF2026',
    });
    expect(location(res)).toContain('ok=');
    const coupon = stripe.calls.find((c) => c.path === '/v1/coupons');
    expect(coupon?.params).toMatchObject({
      percent_off: 20,
      duration: 'repeating',
      duration_in_months: 3,
      max_redemptions: 100,
    });
    const [row] = await h.db.query<{ code: string }>('select code from billing_promotion_codes');
    expect(row?.code).toBe('BF2026');
  });
});

describe('migração dos assinantes do WordPress', () => {
  it('simulação aponta ações e divergências; importação é idempotente e não escreve na Stripe', async () => {
    await seedUser(h, 'legacy.existing@example.com');
    const legacy = (id: string, customer: string, status: string) => ({
      ...sub(id, customer, status),
      metadata: {},
    });
    stripe.subscriptions = [
      legacy('sub_leg1', 'cus_leg1', 'active'),
      legacy('sub_leg2', 'cus_leg2', 'active'),
      legacy('sub_leg3', 'cus_leg3', 'unpaid'),
      legacy('sub_leg4', 'cus_leg4', 'active'),
      legacy('sub_leg5', 'cus_leg5', 'active'),
    ];
    stripe.customers = [
      { id: 'cus_leg1', email: 'legacy.existing@example.com' },
      { id: 'cus_leg2', email: 'legacy.new@example.com' },
      { id: 'cus_leg3', email: 'legacy.unpaid@example.com' },
      { id: 'cus_leg4', email: 'dup@example.com' },
      { id: 'cus_leg5', email: 'DUP@example.com' },
    ];
    const writes = stripe.writes().length;
    const root = await mfaBrowser('root@example.com');
    let csrf = await csrfOf(root, '/admin/subscriptions/migration');
    const sim = await root.post('/admin/subscriptions/migration/simulate', { _csrf: csrf });
    expect(location(sim)).toContain('run=');
    const [run] = await h.db.query<{
      rows: { subscription: string; action: string; issues: string[] }[];
    }>(
      `select rows from billing_migration_runs where mode = 'simulation' order by id desc limit 1`,
    );
    const by = Object.fromEntries((run?.rows ?? []).map((r) => [r.subscription, r]));
    expect(by.sub_leg1?.action).toBe('link_existing_account');
    expect(by.sub_leg2?.action).toBe('create_account');
    expect(by.sub_leg3?.action).toBe('record_only');
    expect(by.sub_leg4?.action).toBe('review');
    expect(by.sub_leg4?.issues).toContain('email_com_varias_assinaturas_vivas');
    expect(await userId('legacy.new@example.com')).toBe(''); // simulação não cria nada
    const csv = await root.request(
      `${new URL(location(sim), h.base).pathname.replace(/\/migration$/, '')}/migration/${new URL(location(sim), h.base).searchParams.get('run')}.csv`,
    );
    expect(csv.headers.get('content-type')).toContain('text/csv');

    csrf = await csrfOf(root, '/admin/subscriptions/migration');
    expect(
      location(
        await root.post('/admin/subscriptions/migration/import', { _csrf: csrf, confirm: 'sim' }),
      ),
    ).toContain('err=');
    for (let i = 0; i < 2; i++) {
      csrf = await csrfOf(root, '/admin/subscriptions/migration');
      await root.post('/admin/subscriptions/migration/import', {
        _csrf: csrf,
        confirm: 'IMPORTAR',
      });
    }
    const existing = await userId('legacy.existing@example.com');
    const created = await userId('legacy.new@example.com');
    // E-mail que já tinha GamePro ID: a importação não vincula sozinha; fica pendente até o titular confirmar.
    expect(await effectiveEntitlements(h.db, existing)).toEqual([]);
    expect(await effectiveEntitlements(h.db, created)).toHaveLength(3);
    const [counts] = await h.db.query<{ users: number; links: number; subs: number }>(
      `select (select count(*) from user_emails where email_normalized = 'legacy.new@example.com')::int as users,
              (select count(*) from billing_customer_links l join billing_customers c on c.id = l.customer_id
                where c.stripe_customer_id like 'cus_leg%')::int as links,
              (select count(*) from billing_subscriptions where origin = 'legacy_wordpress')::int as subs`,
    );
    expect(counts).toEqual({ users: 1, links: 1, subs: 5 });
    const [pend] = await h.db.query<{ link_status: string }>(
      `select link_status from billing_customers where stripe_customer_id = 'cus_leg1'`,
    );
    expect(pend?.link_status).toBe('pending');
    // Titular logado, mas com o e-mail ainda NÃO verificado: nada aparece e nada vincula.
    await h.db.query(`update user_emails set verified_at = null where user_id = $1`, [existing]);
    const eb = await plainBrowser('legacy.existing@example.com');
    expect(await (await eb.request('/account/subscription')).text()).not.toContain(
      'data-pending-claim',
    );
    await eb.post('/account/subscription/claim-verified', {});
    expect(await effectiveEntitlements(h.db, existing)).toEqual([]);
    // Com o e-mail verificado (prova de controle), o titular confirma e recebe os direitos.
    await h.db.query(`update user_emails set verified_at = now() where user_id = $1`, [existing]);
    expect(await (await eb.request('/account/subscription')).text()).toContain(
      'data-pending-claim',
    );
    expect((await eb.post('/account/subscription/claim-verified', {})).status).toBe(200);
    expect(await effectiveEntitlements(h.db, existing)).toHaveLength(3);
    const [method] = await h.db.query<{ method: string }>(
      `select l.method from billing_customer_links l join billing_customers c on c.id = l.customer_id
        where c.stripe_customer_id = 'cus_leg1'`,
    );
    expect(method?.method).toBe('claim');
    const [dup] = await h.db.query<{ link_status: string }>(
      `select link_status from billing_customers where stripe_customer_id = 'cus_leg4'`,
    );
    expect(dup?.link_status).toBe('unlinked');
    expect(stripe.writes().length).toBe(writes); // nenhuma escrita na Stripe
    // Legado não recebe e-mail de cobrança enquanto o WordPress ainda envia os dele.
    expect(
      await lastMail('legacy.existing@example.com', 'billing_subscription_started'),
    ).toBeUndefined();
  });
});

describe('API para aplicações', () => {
  it('/v1/apps/:appId/entitlements: client confidencial do próprio app', async () => {
    const created = await createClient(
      h.db,
      h.box,
      {
        clientId: 'cs2pro-server',
        applicationKey: 'cs2pro',
        name: 'CS2 PRO server',
        type: 'confidential',
        redirectUris: ['https://cs2.example/cb'],
      },
      { allowLoopback: false },
    );
    const auth = (id: string, secret: string) =>
      `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
    const owner = await userId('owner@example.com');
    const url = `${h.base}/v1/apps/cs2pro/entitlements?user=${owner}`;
    expect((await fetch(url)).status).toBe(401);
    expect(
      (await fetch(url, { headers: { authorization: auth('cs2pro-server', 'errado') } })).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${h.base}/v1/apps/academy/entitlements?user=${owner}`, {
          headers: { authorization: auth('cs2pro-server', created.clientSecret ?? '') },
        })
      ).status,
    ).toBe(403);
    const ok = await fetch(url, {
      headers: { authorization: auth('cs2pro-server', created.clientSecret ?? '') },
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { app: string; active: boolean };
    expect(body.app).toBe('cs2pro');
    expect(typeof body.active).toBe('boolean');
  });

  it('relatório CSV exige papel financeiro e é auditado', async () => {
    const support = await mfaBrowser('support@example.com');
    expect((await support.request('/admin/subscriptions/reports/subscriptions.csv')).status).toBe(
      403,
    );
    const root = await mfaBrowser('root@example.com');
    const res = await root.request('/admin/subscriptions/reports/subscriptions.csv');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('sub_claim');
    const [a] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'billing.report.export'`,
    );
    expect(a?.n).toBeGreaterThan(0);
  });
});
