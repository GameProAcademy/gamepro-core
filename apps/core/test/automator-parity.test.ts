/**
 * Paridade com as 4 receitas do Uncanny Automator (WordPress) e painel do assinante.
 * Ver docs/subscriptions/automator-parity.md (cada teste cita a receita/ação equivalente).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTestModePolicies, TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { localeForCountry } from '../src/billing/country-locale.js';
import { effectiveEntitlements } from '../src/billing/entitlements.js';
import { storeEvent, stripeEventSchema, type StripeEvent } from '../src/billing/events.js';
import {
  expireGracePeriods,
  processPendingEvents,
  sendGraceReminders,
} from '../src/billing/processor.js';
import type { Params, StripeApi, StripeObject } from '../src/billing/stripe-api.js';
import { renderBillingEmail } from '../src/mail/billing-templates.js';
import {
  Browser,
  location,
  loginSession,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

interface Call {
  path: string;
  params: Params;
}

class PortalStripe implements StripeApi {
  readonly livemode = false;
  calls: Call[] = [];
  rejectFlows = false;
  get(path: string): Promise<StripeObject> {
    return Promise.reject(new Error(`GET inesperado ${path}`));
  }
  post(path: string, params: Params): Promise<StripeObject> {
    this.calls.push({ path, params });
    if (path === '/v1/billing_portal/sessions') {
      if (this.rejectFlows && params.flow_data) {
        return Promise.reject(new Error('flow não habilitado na configuração'));
      }
      return Promise.resolve({ url: `https://billing.stripe.com/p/session/t${this.calls.length}` });
    }
    if (path.startsWith('/v1/subscriptions/')) {
      return Promise.resolve({ id: path.split('/').at(-1), cancel_at_period_end: false });
    }
    return Promise.reject(new Error(`POST inesperado ${path}`));
  }
  del(): Promise<StripeObject> {
    return Promise.reject(new Error('não usado'));
  }
}

let h: Harness;
const stripe = new PortalStripe();
let seq = 0;
const DAY = 86_400;
const T0 = Math.floor(Date.now() / 1000) - 60;

function event(type: string, object: Record<string, unknown>, created = T0): StripeEvent {
  seq += 1;
  return stripeEventSchema.parse({
    id: `evt_par${seq}x${created}`,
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
const ctx = () => ({
  issuer: h.base,
  mail: { transport: 'outbox' as const },
  legacyCustomerEmails: false,
});
function sub(
  id: string,
  customer: string,
  status: string,
  interval: 'month' | 'year' = 'month',
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    object: 'subscription',
    customer,
    status,
    currency: 'brl',
    cancel_at_period_end: false,
    current_period_end: T0 + (interval === 'year' ? 365 : 30) * DAY,
    start_date: T0 - 10 * DAY,
    metadata: { gamepro_origin: 'core' },
    items: {
      data: [
        {
          price: {
            id: interval === 'year' ? 'price_brlYear' : 'price_brlMonth',
            product: TEST_MODE_PASS_PRODUCT,
            unit_amount: interval === 'year' ? 19990 : 1990,
            currency: 'brl',
            recurring: { interval },
          },
          quantity: 1,
        },
      ],
    },
    ...extra,
  };
}
function checkout(
  id: string,
  customer: string,
  subscription: string,
  email: string,
  country: string | null,
  metadataLocale = 'pt-BR',
) {
  return {
    id,
    object: 'checkout.session',
    mode: 'subscription',
    customer,
    subscription,
    client_reference_id: null,
    metadata: { gamepro_locale: metadataLocale },
    customer_details: {
      email,
      name: 'Jogador Teste',
      address: country ? { country } : null,
    },
  };
}
async function userOf(email: string) {
  const [u] = await h.db.query<{ id: string; preferred_locale: string }>(
    `select e.user_id as id, p.preferred_locale from user_emails e
       join user_profiles p on p.user_id = e.user_id
      where e.email_normalized = lower($1)`,
    [email],
  );
  return u;
}
async function mails(email: string, template: string) {
  return h.db.query<{ subject: string; text_body: string }>(
    `select subject, text_body from email_outbox where lower(to_address) = lower($1) and template = $2
      order by created_at`,
    [email, template],
  );
}
async function browserFor(email: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginSession(h, b, { email });
  return b;
}
async function linkUser(email: string, customer: string, subscription: Record<string, unknown>) {
  await seedUser(h, email);
  const u = await userOf(email);
  await feed([
    event('customer.subscription.created', subscription),
    event('checkout.session.completed', {
      id: `cs_test_${customer}`,
      object: 'checkout.session',
      mode: 'subscription',
      customer,
      subscription: subscription.id,
      client_reference_id: u?.id,
      customer_details: { email },
    }),
  ]);
  return u?.id ?? '';
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, stripe, paymentMode: 'paid' });
  await seedPublicClient(h);
  await seedTestModePolicies(h.db, 'test');
});
afterAll(async () => {
  await h?.close();
});

describe('receita "Assinatura Aprovada → Criar Usuário + Mensal/Anual + Cursos + Idioma"', () => {
  it('idioma pelo país da cobrança, como no WordPress (BR, PT, FR, ES/MX/AR/CL/UY, US/UK/GB/AU/NZ, outros → en)', () => {
    expect(localeForCountry('BR')).toBe('pt-BR');
    expect(localeForCountry('pt')).toBe('pt-PT');
    expect(localeForCountry('FR')).toBe('fr');
    for (const c of [
      'ES',
      'MX',
      'AR',
      'CL',
      'UY',
      'CO',
      'PE',
      'VE',
      'EC',
      'BO',
      'PY',
      'CR',
      'PA',
    ]) {
      expect(localeForCountry(c)).toBe('es');
    }
    for (const c of ['DO', 'GT', 'HN', 'SV', 'NI', 'CU', 'PR', 'GQ'])
      expect(localeForCountry(c)).toBe('es');
    for (const c of ['US', 'UK', 'GB', 'AU', 'NZ', 'DE', 'JP', 'IT']) {
      expect(localeForCountry(c)).toBe('en');
    }
    expect(localeForCountry(null)).toBeUndefined();
    expect(localeForCountry('Brasil')).toBeUndefined();
  });

  it('conta criada no pagamento: país manda no idioma; sem país vale o idioma do checkout; sem senha padrão', async () => {
    await feed([
      event('customer.subscription.created', sub('sub_fr1', 'cus_fr1', 'active')),
      event(
        'checkout.session.completed',
        checkout('cs_test_fr1', 'cus_fr1', 'sub_fr1', 'fr@example.com', 'FR', 'es'),
      ),
      event('customer.subscription.created', sub('sub_co1', 'cus_co1', 'active')),
      event(
        'checkout.session.completed',
        checkout('cs_test_co1', 'cus_co1', 'sub_co1', 'co@example.com', 'DE', 'pt-BR'),
      ),
      event('customer.subscription.created', sub('sub_nc1', 'cus_nc1', 'active')),
      event(
        'checkout.session.completed',
        checkout('cs_test_nc1', 'cus_nc1', 'sub_nc1', 'nc@example.com', null, 'es'),
      ),
    ]);
    expect((await userOf('fr@example.com'))?.preferred_locale).toBe('fr');
    expect((await userOf('co@example.com'))?.preferred_locale).toBe('en');
    expect((await userOf('nc@example.com'))?.preferred_locale).toBe('es');
    const [c] = await h.db.query<{ country: string }>(
      `select country from billing_customers where stripe_customer_id = 'cus_fr1'`,
    );
    expect(c?.country).toBe('FR');
    const welcome = await mails('fr@example.com', 'billing_account_created');
    expect(welcome).toHaveLength(1);
    // Nada de "gamepro123": o e-mail leva um link de uso único para criar a senha.
    expect(welcome[0]?.text_body).not.toMatch(/gamepro123/i);
    expect(welcome[0]?.text_body).toMatch(/token=[A-Za-z0-9_-]{43}/);
  });

  it('mensal: acesso completo sem bônus; anual: acesso completo + conteúdo bônus; troca de ciclo ajusta o bônus', async () => {
    const monthly = (await userOf('fr@example.com'))?.id ?? '';
    const ents = await effectiveEntitlements(h.db, monthly);
    expect(ents.map((e) => `${e.app}:${e.entitlement}`)).toEqual([
      'academy:all_access',
      'community:all_access',
      'cs2pro:all_access',
    ]);
    const yearly = await linkUser(
      'anual@example.com',
      'cus_y1',
      sub('sub_y1', 'cus_y1', 'active', 'year'),
    );
    expect(
      (await effectiveEntitlements(h.db, yearly)).map((e) => `${e.app}:${e.entitlement}`),
    ).toEqual([
      'academy:all_access',
      'academy:bonus_content',
      'community:all_access',
      'cs2pro:all_access',
    ]);
    const [item] = await h.db.query<{
      recurring_interval: string;
      unit_amount: string;
      currency: string;
    }>(
      `select recurring_interval, unit_amount, currency from billing_subscription_items
        where stripe_subscription_id = 'sub_y1'`,
    );
    expect(item?.recurring_interval).toBe('year');
    expect(Number(item?.unit_amount)).toBe(19990);
    expect(item?.currency).toBe('brl');
    // Anual → mensal (portal): bônus revogado com histórico; resto intacto.
    await feed([
      event('customer.subscription.updated', sub('sub_y1', 'cus_y1', 'active', 'month'), T0 + 5),
    ]);
    const after = await effectiveEntitlements(h.db, yearly);
    expect(after.map((e) => e.entitlement)).not.toContain('bonus_content');
    expect(after).toHaveLength(3);
    const [hist] = await h.db.query<{ to_status: string }>(
      `select eh.to_status from entitlement_history eh join entitlement_grants g on g.id = eh.grant_id
        where g.source_id = 'sub_y1' and g.entitlement_key = 'bonus_content' order by eh.id desc limit 1`,
    );
    expect(hist?.to_status).toBe('revoked');
  });
});

describe('receita "Pagamento Falhou (Grace Period)": régua D0 → D3 → véspera → suspensão', () => {
  it('lembrete no 3º dia e último aviso na véspera, uma vez cada; suspensão no fim da carência', async () => {
    await linkUser('devedor@example.com', 'cus_pd1', sub('sub_pd1', 'cus_pd1', 'active'));
    const failAt = T0 + 10;
    await feed([
      event('customer.subscription.updated', sub('sub_pd1', 'cus_pd1', 'past_due'), failAt),
    ]);
    expect(await mails('devedor@example.com', 'billing_payment_failed')).toHaveLength(1);
    const at = (days: number) => new Date((failAt + days * DAY) * 1000);
    expect(await sendGraceReminders(h.db, at(2.9), ctx())).toBe(0);
    expect(await sendGraceReminders(h.db, at(3), ctx())).toBe(1);
    expect(await sendGraceReminders(h.db, at(4), ctx())).toBe(0);
    const reminder = await mails('devedor@example.com', 'billing_payment_reminder');
    expect(reminder).toHaveLength(1);
    expect(reminder[0]?.subject).toContain('Pro Player');
    expect(await sendGraceReminders(h.db, at(6), ctx())).toBe(1);
    expect(await sendGraceReminders(h.db, at(6.5), ctx())).toBe(0);
    expect(await mails('devedor@example.com', 'billing_access_final_notice')).toHaveLength(1);
    expect(await expireGracePeriods(h.db, at(6.9), ctx())).toBe(0);
    expect(await expireGracePeriods(h.db, at(7), ctx())).toBe(1);
    expect(await mails('devedor@example.com', 'billing_access_suspended')).toHaveLength(1);
    expect(
      await effectiveEntitlements(h.db, (await userOf('devedor@example.com'))?.id ?? ''),
    ).toEqual([]);
  });

  it('pagou durante a carência: nenhum lembrete sai depois (condição "ainda overdue" da receita)', async () => {
    await linkUser('pagou@example.com', 'cus_pd2', sub('sub_pd2', 'cus_pd2', 'active'));
    const failAt = T0 + 20;
    await feed([
      event('customer.subscription.updated', sub('sub_pd2', 'cus_pd2', 'past_due'), failAt),
    ]);
    await feed([
      event('customer.subscription.updated', sub('sub_pd2', 'cus_pd2', 'active'), failAt + DAY),
    ]);
    expect(await sendGraceReminders(h.db, new Date((failAt + 3 * DAY) * 1000), ctx())).toBe(0);
    expect(await mails('pagou@example.com', 'billing_payment_reminder')).toHaveLength(0);
    expect(await mails('pagou@example.com', 'billing_access_restored')).toHaveLength(1);
  });

  it('job atrasado (lembrete e último aviso vencidos juntos): só o último aviso, nunca os dois', async () => {
    await linkUser('atraso@example.com', 'cus_pd3', sub('sub_pd3', 'cus_pd3', 'active'));
    const failAt = T0 + 30;
    await feed([
      event('customer.subscription.updated', sub('sub_pd3', 'cus_pd3', 'past_due'), failAt),
    ]);
    expect(await sendGraceReminders(h.db, new Date((failAt + 6.2 * DAY) * 1000), ctx())).toBe(1);
    expect(await sendGraceReminders(h.db, new Date((failAt + 6.4 * DAY) * 1000), ctx())).toBe(0);
    expect(await mails('atraso@example.com', 'billing_payment_reminder')).toHaveLength(0);
    expect(await mails('atraso@example.com', 'billing_access_final_notice')).toHaveLength(1);
  });

  it('e-mails novos nos 5 idiomas, sem lacunas', () => {
    for (const locale of ['pt-BR', 'pt-PT', 'en', 'es', 'fr'] as const) {
      for (const t of ['billing_payment_reminder', 'billing_access_final_notice'] as const) {
        const m = renderBillingEmail(t, locale, {
          name: 'Ana',
          graceUntil: '20/12/2026',
          url: 'https://id.gamepro.gg/account/subscription',
        });
        expect(m.subject.length).toBeGreaterThan(10);
        expect(m.html).toContain('https://id.gamepro.gg/account/subscription');
        expect(m.text).not.toMatch(/undefined|\{\{/);
      }
    }
  });
});

describe('receita "Assinatura Cancelada" + painel do assinante (Customer Portal)', () => {
  it('ativa: mostra ciclo, valor, próxima cobrança; cancelar abre o flow de cancelamento da Stripe só para a própria assinatura', async () => {
    await linkUser('painel@example.com', 'cus_pn1', sub('sub_pn1', 'cus_pn1', 'active', 'year'));
    await feed([
      event('invoice.paid', {
        id: 'in_pn1',
        customer: 'cus_pn1',
        subscription: 'sub_pn1',
        status: 'paid',
        currency: 'brl',
        amount_due: 19990,
        amount_paid: 19990,
        hosted_invoice_url: 'https://invoice.stripe.com/i/pn1',
        invoice_pdf: 'https://pay.stripe.com/invoice/pn1/pdf',
      }),
    ]);
    const b = await browserFor('painel@example.com');
    const html = await (await b.request('/account/subscription')).text();
    expect(html).toContain('anual');
    expect(html).toContain('R$');
    expect(html).toContain('Próxima cobrança');
    expect(html).toContain('Trocar plano');
    expect(html).toContain('Cancelar assinatura');
    expect(html).toContain('https://pay.stripe.com/invoice/pn1/pdf');
    expect(html).toContain('Conteúdo bônus');
    expect(html).toContain('Perguntas frequentes');

    const res = await b.post('/account/subscription/portal', {
      flow: 'subscription_cancel',
      subscription: 'sub_pn1',
    });
    expect(location(res)).toMatch(/^https:\/\/billing\.stripe\.com\//);
    const call = stripe.calls.at(-1);
    expect(call?.params).toMatchObject({
      customer: 'cus_pn1',
      flow_data: { type: 'subscription_cancel', subscription_cancel: { subscription: 'sub_pn1' } },
    });
    // Assinatura de outra pessoa: nenhuma sessão de portal é criada.
    const before = stripe.calls.length;
    const other = await b.post('/account/subscription/portal', {
      flow: 'subscription_cancel',
      subscription: 'sub_pd1',
    });
    expect(other.status).toBe(409);
    expect(stripe.calls.length).toBe(before);
    // Atualizar pagamento: flow payment_method_update.
    await b.post('/account/subscription/portal', { flow: 'payment_method_update' });
    expect(stripe.calls.at(-1)?.params).toMatchObject({
      flow_data: { type: 'payment_method_update' },
    });
  });

  it('flow desligado na configuração do portal: cai na página inicial do portal (não quebra)', async () => {
    stripe.rejectFlows = true;
    const b = await browserFor('painel@example.com');
    const res = await b.post('/account/subscription/portal', {
      flow: 'subscription_update',
      subscription: 'sub_pn1',
    });
    stripe.rejectFlows = false;
    expect(location(res)).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect(stripe.calls.at(-1)?.params.flow_data).toBeUndefined();
  });

  it('cancelamento agendado: acesso até o fim do período, aviso e botão reativar (Stripe é a fonte da verdade)', async () => {
    await feed([
      event(
        'customer.subscription.updated',
        sub('sub_pn1', 'cus_pn1', 'active', 'year', { cancel_at_period_end: true }),
        T0 + 100,
      ),
    ]);
    expect(await mails('painel@example.com', 'billing_cancellation_scheduled')).toHaveLength(1);
    const uid = (await userOf('painel@example.com'))?.id ?? '';
    expect(await effectiveEntitlements(h.db, uid)).toHaveLength(4); // acesso mantido até o fim do período
    const b = await browserFor('painel@example.com');
    const html = await (await b.request('/account/subscription')).text();
    expect(html).toContain('Cancelamento agendado');
    expect(html).toContain('Reativar assinatura');
    expect(html).not.toContain('Cancelar assinatura');
    const res = await b.post('/account/subscription/reactivate', { subscription: 'sub_pn1' });
    expect(location(res)).toContain('reactivated=1');
    const call = stripe.calls.at(-1);
    expect(call).toEqual({
      path: '/v1/subscriptions/sub_pn1',
      params: { cancel_at_period_end: false },
    });
    const [a] = await h.db.query<{ action: string }>(
      `select action from audit_logs where action = 'billing.subscription.reactivate' limit 1`,
    );
    expect(a?.action).toBe('billing.subscription.reactivate');
    // Fim do período (Stripe apaga a assinatura): acesso encerrado e e-mail de encerramento.
    await feed([
      event(
        'customer.subscription.deleted',
        sub('sub_pn1', 'cus_pn1', 'canceled', 'year'),
        T0 + 200,
      ),
    ]);
    expect(await effectiveEntitlements(h.db, uid)).toEqual([]);
    expect(await mails('painel@example.com', 'billing_subscription_canceled')).toHaveLength(1);
  });

  it('reativar só a própria assinatura e só se houver cancelamento agendado', async () => {
    const b = await browserFor('painel@example.com');
    const n = stripe.calls.length;
    expect(
      (await b.post('/account/subscription/reactivate', { subscription: 'sub_pd1' })).status,
    ).toBe(404);
    expect(
      (await b.post('/account/subscription/reactivate', { subscription: 'sub_pn1' })).status,
    ).toBe(409);
    expect(stripe.calls.length).toBe(n);
  });

  it('inadimplente com fatura em aberto: botão para pagar a fatura e para atualizar o cartão', async () => {
    await linkUser('aberto@example.com', 'cus_op1', sub('sub_op1', 'cus_op1', 'active'));
    await feed([
      event('customer.subscription.updated', sub('sub_op1', 'cus_op1', 'past_due'), T0 + 50),
      event('invoice.payment_failed', {
        id: 'in_op1',
        customer: 'cus_op1',
        subscription: 'sub_op1',
        status: 'open',
        currency: 'brl',
        amount_due: 1990,
        amount_paid: 0,
        hosted_invoice_url: 'https://invoice.stripe.com/i/op1',
      }),
    ]);
    const b = await browserFor('aberto@example.com');
    const html = await (await b.request('/account/subscription')).text();
    expect(html).toContain('Pagamento pendente');
    expect(html).toContain('https://invoice.stripe.com/i/op1');
    expect(html).toContain('Pagar fatura em aberto');
    expect(html).toContain('Atualizar forma de pagamento');
    expect(html).toContain('Em aberto');
  });
});

describe('planos à venda', () => {
  it('economia do anual só quando o mercado é inequívoco (USD EUA x USD LATAM sem rótulo não mostra %)', async () => {
    const rows: [string, string, number, string, string | null][] = [
      ['price_usdUsM', 'usd', 1790, 'month', null],
      ['price_usdLaM', 'usd', 399, 'month', null],
      ['price_usdUsY', 'usd', 17990, 'year', null],
      ['price_usdLaY', 'usd', 3990, 'year', null],
      ['price_eurM', 'eur', 1490, 'month', 'Euro / Europa'],
      ['price_eurY', 'eur', 14990, 'year', 'Euro / Europa'],
    ];
    await h.db.query(
      `insert into billing_products (stripe_product_id, livemode, name, active) values ($1, false, 'Passe CS2 PRO', true)
       on conflict (stripe_product_id) do nothing`,
      [TEST_MODE_PASS_PRODUCT],
    );
    for (const [id, cur, amount, interval, nick] of rows) {
      await h.db.query(
        `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
            recurring_interval, recurring_interval_count, active, checkout_enabled, nickname)
         values ($1, $2, false, $3, $4, $5, 1, true, true, $6)`,
        [id, TEST_MODE_PASS_PRODUCT, cur, amount, interval, nick],
      );
    }
    // Como a sincronização faz: preço recorrente do produto do Passe entra no plano "passe".
    await h.db.query(
      `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id)
       select pr.stripe_price_id, false, (select id from gamepro_plans where slug = 'passe')
         from billing_prices pr where pr.stripe_product_id = $1 on conflict do nothing`,
      [TEST_MODE_PASS_PRODUCT],
    );
    // Página pública: só preço com mercado inequívoco (explícito ou pelo rótulo da Stripe) aparece; USD sem
    // rótulo fica fora (não dá para saber se é EUA ou LATAM) e a economia mostrada é a do mercado certo.
    const html = await (
      await new Browser(h.base).request('/subscribe?lang=pt-BR', {
        headers: { 'cf-ipcountry': 'PT' },
      })
    ).text();
    expect(html).toContain('data-market="EU"');
    expect(html).toContain('value="price_eurY"');
    expect(html).not.toContain('price_usdUsY');
    expect(html).not.toContain('price_usdLaY');
    const pcts = html.match(/economize (\d+)%/g) ?? [];
    expect(pcts.length).toBeGreaterThan(0);
    expect(new Set(pcts)).toEqual(new Set(['economize 16%']));
  });
});
