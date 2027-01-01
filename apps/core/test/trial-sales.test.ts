/** Teste grátis com cartão e medição de vendas por canal (pedido do dono, 01/01/2027). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readParams, resolveAttribution, salesBySource } from '../src/billing/attribution.js';
import { createCheckout, trialDaysFor } from '../src/billing/checkout.js';
import { checkoutDoneState } from '../src/billing/checkout-done.js';
import { subscribeMoreHtml } from '../src/billing/subscribe-more.js';
import { createGaClient, sendGaConversions, type GaClient } from '../src/billing/ga4.js';
import { billingMetrics } from '../src/billing/metrics.js';
import { applyEvent } from '../src/billing/processor.js';
import type { Params, StripeApi, StripeObject } from '../src/billing/stripe-api.js';
import { seedUser, startHarness, type Harness } from './harness.js';

const PRICE = 'price_trialMonth';
const PRODUCT = 'prod_trialPass';
const now = Math.floor(Date.now() / 1000);

class Stripe implements StripeApi {
  readonly livemode = false;
  posts: { params: Params; key?: string }[] = [];
  session: StripeObject = {};
  get = () => Promise.resolve(this.session);
  post(_path: string, params: Params, key?: string) {
    this.posts.push({ params, key });
    const id = `cs_test_${this.posts.length}`;
    return Promise.resolve({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
  }
  del = () => Promise.reject(new Error('não usado'));
}
interface Sent {
  who: { clientId: string; sessionId?: string | null };
  name: string;
  params?: Record<string, unknown>;
}

describe('origem da visita', () => {
  const from = (qs: string) =>
    resolveAttribution(readParams(Object.fromEntries(new URLSearchParams(qs))));

  it('o canal de fora vale mais que o botão do site; o botão fica registrado à parte', () => {
    expect(
      from(
        'utm_source=gamepro_hub&utm_medium=landing_page&utm_campaign=cs2_analytics&utm_content=hero_pt-br&gp_src=Instagram&gp_med=bio&gp_cmp=semana1&gp_ga=123.456.789',
      ),
    ).toEqual({
      source: 'instagram',
      medium: 'bio',
      campaign: 'semana1',
      page: 'cs2_analytics',
      cta: 'hero_pt-br',
      ga: { clientId: '123.456', sessionId: '789' },
    });
    expect(from('utm_source=gamepro_hub&gp_ref=www.google.com')).toMatchObject({
      source: 'google.com',
      medium: 'referral',
    });
    expect(from('utm_source=gamepro_hub')).toMatchObject({ source: 'gamepro.gg', medium: 'none' });
    expect(from('utm_source=email&utm_medium=convite&utm_campaign=passe_2')).toMatchObject({
      source: 'email',
      campaign: 'passe_2',
    });
    expect(from('')).toEqual({ source: 'direct', medium: 'none' });
  });

  it('descarta marcação, texto comprido, listas e código do Google inválido', () => {
    const p = readParams({
      utm_source: '<b>"x\'</b>',
      utm_medium: ['a'],
      gp_ga: 'abc',
      from: 'y'.repeat(200),
    });
    expect(p.utm_source).toBe('bx/b');
    expect(p.utm_medium).toBeUndefined();
    expect(p.from).toHaveLength(80);
    expect(resolveAttribution(p).ga).toBeUndefined();
  });
});

describe('teste grátis de 7 dias', () => {
  let h: Harness;
  const stripe = new Stripe();
  const sent: Sent[] = [];
  const ga: GaClient = {
    send: (who, name, params) => {
      sent.push({ who, name, params });
      return Promise.resolve();
    },
  };
  let seq = 0;
  const feed = (type: string, object: Record<string, unknown>) => {
    seq += 1;
    const event = {
      object: 'event' as const,
      id: `evt_trial${seq}`,
      type,
      livemode: false,
      created: now + seq,
      data: { object },
    };
    return h.db.transaction((tx) =>
      applyEvent(tx, event, {
        graceDays: 7,
        now: () => new Date(),
        ctx: {
          issuer: h.base,
          mail: { transport: 'outbox' },
          legacyCustomerEmails: false,
        },
      }),
    );
  };
  const meta = {
    gamepro_origin: 'core',
    gamepro_locale: 'pt-BR',
    gamepro_trial: '7',
    gamepro_src: 'instagram',
    gamepro_med: 'bio',
    gamepro_ga: '123.456.789',
  };
  const sub = (id: string, customer: string, extra: Record<string, unknown> = {}) => ({
    id,
    customer,
    status: 'trialing',
    currency: 'brl',
    cancel_at_period_end: false,
    current_period_end: now + 7 * 86_400,
    trial_end: now + 7 * 86_400,
    metadata: meta,
    items: {
      data: [
        {
          price: {
            id: PRICE,
            product: PRODUCT,
            unit_amount: 1990,
            currency: 'brl',
            recurring: { interval: 'month' },
          },
          quantity: 1,
        },
      ],
    },
    ...extra,
  });
  const mails = (to: string) =>
    h.db.query<{ template: string; text_body: string }>(
      `select template, text_body from email_outbox where lower(to_address) = $1 order by created_at`,
      [to],
    );
  const page = async (qs = '') =>
    (
      await fetch(`${h.base}/subscribe?lang=pt-BR${qs}`, {
        headers: { 'cf-ipcountry': 'BR' },
      })
    ).text();
  const trialDays = (n: number) =>
    h.db.query(`update billing_settings set value = $1::jsonb where key = 'trial_days'`, [
      String(n),
    ]);

  beforeAll(async () => {
    h = await startHarness({ paymentMode: 'paid', stripe, ga });
    await h.db.query(
      `insert into billing_products (stripe_product_id, name, active, livemode) values ($1, 'Passe', true, false)`,
      [PRODUCT],
    );
    await h.db.query(
      `insert into billing_prices (stripe_price_id, stripe_product_id, currency, unit_amount, recurring_interval,
          active, livemode, checkout_enabled, nickname)
       values ($1, $2, 'brl', 1990, 'month', true, false, true, 'Real / Brasil')`,
      [PRICE, PRODUCT],
    );
    await h.db.query(
      `insert into gamepro_plan_prices (plan_id, stripe_price_id, livemode, market)
       select id, $1, false, 'BR' from gamepro_plans where status = 'active' order by created_at limit 1`,
      [PRICE],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('desligado: a página vende como antes; ligado: diz os dias, o valor e quando cobra, nos 5 idiomas', async () => {
    const off = await page();
    expect(off).toContain('data-subscribe-page');
    expect(off).toContain('Assinar agora');
    expect(off).not.toContain('data-trial=');
    await trialDays(7);
    const on = await page('&utm_source=gamepro_hub&gp_src=instagram&gp_ga=1.2.3');
    expect(on).toContain('data-trial="7"');
    expect(on).toContain('Testar 7 dias grátis');
    expect(on).toContain('Teste tudo por 7 dias grátis.');
    expect(on).toMatch(/pp-free">7 dias grátis<[^]*?depois R\$\s19,90\/mês/);
    expect(on).toContain('name="gp_src" value="instagram"');
    for (const l of ['pt-PT', 'en', 'es', 'fr']) {
      const html = await (
        await fetch(`${h.base}/subscribe?lang=${l}`, { headers: { 'cf-ipcountry': 'BR' } })
      ).text();
      expect(html).toContain('data-trial="7"');
      expect(html).not.toMatch(/\{\w+\}/);
    }
    expect(sent.at(-1)).toMatchObject({ name: 'view_subscribe_page', who: { clientId: '1.2' } });
  });

  it('abaixo dos planos: telas, alunos e dúvidas em cada idioma, com a cobrança certa para o teste', async () => {
    for (const l of ['pt-BR', 'pt-PT', 'en', 'es', 'fr']) {
      const html = await (
        await fetch(`${h.base}/subscribe?lang=${l}`, { headers: { 'cf-ipcountry': 'BR' } })
      ).text();
      const more = html.slice(html.indexOf('data-subscribe-more'));
      expect(more.match(/class="pp-shot"/g)).toHaveLength(3);
      expect(more.match(/class="pp-voice"/g)).toHaveLength(3);
      expect(more.match(/class="pp-q"/g)).toHaveLength(6);
      const images = [...more.matchAll(/src="(\/assets\/product\/[^"]+)"/g)].map((m) => m[1] ?? '');
      expect(images).toHaveLength(6);
      for (const src of images) {
        const img = await fetch(h.base + src);
        expect([img.status, img.headers.get('content-type')]).toEqual([200, 'image/webp']);
      }
    }
    expect(subscribeMoreHtml('pt-BR', 7)).toContain('Só depois dos 7 dias grátis');
    expect(subscribeMoreHtml('pt-BR', 0)).toContain('Na hora da assinatura');
    expect(subscribeMoreHtml('pt-BR', 0)).not.toContain('grátis');
  });

  it('o formulário leva a origem para a Stripe e mede o começo do pagamento', async () => {
    const res = await fetch(`${h.base}/subscribe?lang=pt-BR`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
      body: new URLSearchParams({
        price: PRICE,
        gp_src: 'instagram',
        gp_med: 'bio',
        gp_ga: '1.2.3',
      }).toString(),
    });
    expect(res.status).toBe(303);
    const { params, key } = stripe.posts.at(-1) ?? { params: {} };
    expect(params).toMatchObject({
      payment_method_collection: 'always',
      metadata: { gamepro_src: 'instagram', gamepro_trial: '7', gamepro_ga: '1.2.3' },
      subscription_data: { trial_period_days: 7, metadata: { gamepro_src: 'instagram' } },
    });
    expect(sent.at(-1)?.name).toBe('begin_checkout');
    // Mesmo visitante, outra origem: a chave muda (a Stripe recusa a mesma chave com outro pedido).
    await createCheckout(
      h.db,
      { stripe, livemode: false, issuer: h.base },
      { userId: null, email: null, priceId: PRICE, locale: 'pt-BR', ip: '127.0.0.1' },
    );
    expect(stripe.posts.at(-1)?.key).not.toBe(key);
  });

  it('visitante: conta criada, e-mail com data e valor, e a página final não fala em pagamento recebido', async () => {
    await feed('customer.subscription.created', sub('sub_trial1', 'cus_trial1'));
    await feed('checkout.session.completed', {
      id: 'cs_test_trial1',
      mode: 'subscription',
      customer: 'cus_trial1',
      subscription: 'sub_trial1',
      metadata: meta,
      customer_details: { email: 'novo@example.com', address: { country: 'BR' } },
    });
    const list = await mails('novo@example.com');
    expect(list.map((m) => m.template).sort()).toEqual([
      'billing_trial_account_created',
      'billing_trial_started',
    ]);
    for (const m of list) {
      expect(m.text_body).toMatch(/R\$\s19,90/);
      expect(m.text_body).toContain('nada foi cobrado hoje');
      expect(m.text_body).not.toContain('Pagamento confirmado');
    }
    stripe.session = {
      livemode: false,
      mode: 'subscription',
      status: 'complete',
      payment_status: 'no_payment_required',
      customer: 'cus_trial1',
      metadata: meta,
    };
    expect(
      await checkoutDoneState(h.db, { stripe, livemode: false, issuer: h.base }, 'cs_test_x'),
    ).toMatchObject({ kind: 'paid', trial: true, account: 'ready' });
  });

  it('um teste por pessoa: pela conta ou pelo e-mail; quem nunca testou continua podendo', async () => {
    const [u] = await h.db.query<{ user_id: string }>(
      `select user_id from user_emails where email_normalized = 'novo@example.com'`,
    );
    const id = u?.user_id ?? '';
    expect(await trialDaysFor(h.db, false, { userId: id, email: null })).toBe(0);
    expect(await trialDaysFor(h.db, false, { userId: null, email: 'Novo@example.com' })).toBe(0);
    const other = await seedUser(h, 'outro@example.com');
    expect(await trialDaysFor(h.db, false, { userId: other, email: 'outro@example.com' })).toBe(7);
  });

  it('teste não conta como receita; aviso antes da cobrança só para quem não cancelou', async () => {
    const m = await billingMetrics(h.db, false);
    expect(m.byCurrency.find((c) => c.currency === 'brl')?.mrr).toBe(0);
    await feed(
      'customer.subscription.trial_will_end',
      sub('sub_trial1', 'cus_trial1', { cancel_at_period_end: true }),
    );
    expect((await mails('novo@example.com')).map((x) => x.template)).not.toContain(
      'billing_trial_will_end',
    );
    await feed('customer.subscription.trial_will_end', sub('sub_trial1', 'cus_trial1'));
    const warn = (await mails('novo@example.com')).find(
      (x) => x.template === 'billing_trial_will_end',
    );
    expect(warn?.text_body).toMatch(/R\$\s19,90/);
    expect(warn?.text_body).toContain('Cancele antes');
  });

  it('mede o teste e depois a primeira cobrança, uma vez cada; fatura de zero não é venda', async () => {
    sent.length = 0;
    const invoice = (id: string, amount: number) => ({
      id,
      customer: 'cus_trial1',
      subscription: 'sub_trial1',
      status: 'paid',
      currency: 'brl',
      amount_due: amount,
      amount_paid: amount,
    });
    await feed('invoice.paid', invoice('in_zero', 0));
    await sendGaConversions(h.db, ga, false);
    await sendGaConversions(h.db, ga, false);
    expect(sent.map((s) => s.name)).toEqual(['start_trial']);
    expect((await salesBySource(h.db, false)).find((r) => r.source === 'instagram')).toMatchObject({
      checkouts: 1,
      trials: 1,
      inTrial: 1,
      paying: 0,
      revenue: [],
    });
    await feed(
      'customer.subscription.updated',
      sub('sub_trial1', 'cus_trial1', { status: 'active' }),
    );
    await feed('invoice.paid', invoice('in_first', 1990));
    await sendGaConversions(h.db, ga, false);
    await sendGaConversions(h.db, ga, false);
    expect(sent.map((s) => s.name)).toEqual(['start_trial', 'purchase']);
    expect(sent.at(-1)).toMatchObject({
      who: { clientId: '123.456', sessionId: '789' },
      params: { transaction_id: 'in_first', value: 19.9, currency: 'BRL' },
    });
    expect((await salesBySource(h.db, false)).find((r) => r.source === 'instagram')).toMatchObject({
      paying: 1,
      inTrial: 0,
      revenue: [{ currency: 'brl', amount: 1990 }],
    });
  });

  it('falha do Google não perde a venda nem mostra o segredo', async () => {
    const bad = createGaClient('G-TEST', 'segredo-do-google', () =>
      Promise.resolve(new Response('', { status: 500 })),
    );
    const err = await bad.send({ clientId: '1.2' }, 'purchase').catch((e: unknown) => String(e));
    expect(err).toContain('500');
    expect(err).not.toContain('segredo');
    await h.db.query('update billing_attributions set ga_purchase_at = null');
    await expect(sendGaConversions(h.db, bad, false)).rejects.toThrow();
    const [r] = await h.db.query<{ at: string | null }>(
      'select ga_purchase_at as at from billing_attributions',
    );
    expect(r?.at).toBeNull();
  });
});
