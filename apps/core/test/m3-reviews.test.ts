/**
 * Missão 3.0: exclusão da migração por decisão do dono, alerta de duplicidade, revisão individual de acesso
 * legado, aviso de cobrança às plataformas, página pós-pagamento e eventos do webhook do Core.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { billingNotice, subscriptionSummary } from '../src/billing/billing-notice.js';
import { checkoutDoneState, maskEmail } from '../src/billing/checkout-done.js';
import { effectiveEntitlements, syncSubscriptionGrants } from '../src/billing/entitlements.js';
import { planMigration } from '../src/billing/migration.js';
import { applyEvent } from '../src/billing/processor.js';
import {
  decideLegacyAccess,
  detectDuplicates,
  expireTimedGrants,
  type SubFact,
} from '../src/billing/reviews.js';
import type { StripeApi, StripeObject } from '../src/billing/stripe-api.js';
import { addMissingCoreEvents, HANDLED_EVENTS } from '../src/billing/webhook-setup.js';
import { seedUser, startHarness, type Harness } from './harness.js';

let h: Harness;
const NOW = 1_800_000_000;
const opts = { graceDays: 7, now: () => new Date(NOW * 1000) };

const fakeSub = (id: string, customer: string, status = 'active', created = NOW): StripeObject => ({
  id,
  object: 'subscription',
  customer,
  status,
  created,
  livemode: false,
  cancel_at_period_end: false,
  current_period_end: NOW + 30 * 86400,
  currency: 'brl',
  items: {
    data: [
      {
        id: `si_${id.slice(4)}`,
        current_period_end: NOW + 30 * 86400,
        price: {
          id: 'price_m3M',
          product: TEST_MODE_PASS_PRODUCT,
          currency: 'brl',
          unit_amount: 1990,
          recurring: { interval: 'month', interval_count: 1 },
        },
        quantity: 1,
      },
    ],
  },
});

async function linkedSub(id: string, customer: string, email: string, access = 'active') {
  const user = await seedUser(h, email);
  await h.db.query(
    `insert into billing_customers (stripe_customer_id, livemode, user_id, link_status) values ($1, false, $2, 'linked')`,
    [customer, user],
  );
  await h.db.query(
    `insert into billing_subscriptions (stripe_subscription_id, customer_id, livemode, stripe_status, financial_status,
        access_status, currency, current_period_end, origin, last_event_created)
     values ($1, (select id from billing_customers where stripe_customer_id = $2), false, 'active', 'paid', $3,
             'brl', to_timestamp($4), 'stripe', 1)`,
    [id, customer, access, NOW + 30 * 86400],
  );
  await h.db.query(
    `insert into billing_subscription_items (stripe_subscription_id, stripe_price_id, stripe_product_id, quantity,
        recurring_interval, unit_amount, currency) values ($1, 'price_m3M', $2, 1, 'month', 1990, 'brl')`,
    [id, TEST_MODE_PASS_PRODUCT],
  );
  await h.db.transaction((tx) => syncSubscriptionGrants(tx, id, 'test'));
  return user;
}

beforeAll(async () => {
  h = await startHarness();
  await h.db.query(
    `insert into billing_products (stripe_product_id, livemode, name, active) values ($1, false, 'Passe', true)
     on conflict (stripe_product_id) do nothing`,
    [TEST_MODE_PASS_PRODUCT],
  );
  await h.db.query(
    `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
        recurring_interval, recurring_interval_count, active) values ('price_m3M', $1, false, 'brl', 1990, 'month', 1, true)`,
    [TEST_MODE_PASS_PRODUCT],
  );
  await h.db.query(
    `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id)
     values ('price_m3M', false, (select id from gamepro_plans where slug = 'passe'))`,
  );
});
afterAll(async () => {
  await h.close();
});

describe('alerta de duplicidade', () => {
  const f = (
    s: string,
    c: string,
    email: string | null,
    created: number,
    fp?: string,
  ): SubFact => ({
    subscription: s,
    customer: c,
    email,
    status: 'active',
    plan: 'passe',
    created,
    paymentFingerprint: fp ?? null,
  });

  it('mesmo e-mail em dois clientes, mesmo plano: sugere a mais antiga; nunca vira ação', () => {
    const out = detectDuplicates(
      [f('sub_B', 'cus_2', 'X@ex.com', 20, 'fp1'), f('sub_A', 'cus_1', 'x@ex.com', 10, 'fp1')],
      new Set(['sub_B']),
    );
    const byEmail = out.find((c) => c.kind === 'duplicate_customer_email');
    expect(byEmail?.details.oldest).toBe('sub_A');
    expect(byEmail?.details.subscriptions).toEqual(['sub_A', 'sub_B']);
    expect(byEmail?.details.excluded).toEqual(['sub_B']);
    expect(out.some((c) => c.kind === 'same_payment_method')).toBe(true);
    // Nenhum dado de cartão vai para os detalhes.
    expect(JSON.stringify(out)).not.toContain('fp1');
  });

  it('mesmo cliente com duas assinaturas do mesmo plano; assinaturas encerradas não contam', () => {
    const out = detectDuplicates([
      f('sub_1', 'cus_1', null, 1),
      f('sub_2', 'cus_1', null, 2),
      { ...f('sub_3', 'cus_9', 'y@ex.com', 3), status: 'canceled' },
      f('sub_4', 'cus_8', 'y@ex.com', 4),
    ]);
    expect(out.map((c) => c.kind)).toEqual(['duplicate_subscription']);
  });
});

describe('exclusão por decisão do dono (cobrança duplicada)', () => {
  it('a mais nova fica `excluded_by_owner` e a mais antiga deixa de ir para revisão', async () => {
    await h.db.query(
      `insert into billing_migration_exclusions (stripe_subscription_id, livemode, reason)
       values ('sub_dupNew', false, 'decisão do proprietário: assinatura duplicada mais nova')`,
    );
    const customers = new Map<string, StripeObject>([
      ['cus_dupOld', { id: 'cus_dupOld', email: 'dup@example.com' }],
      ['cus_dupNew', { id: 'cus_dupNew', email: 'dup@example.com' }],
    ]);
    const { rows } = await planMigration(
      h.db,
      [
        fakeSub('sub_dupOld', 'cus_dupOld', 'active', 10),
        fakeSub('sub_dupNew', 'cus_dupNew', 'active', 20),
      ],
      customers,
      [],
      NOW,
    );
    const by = Object.fromEntries(rows.map((r) => [r.subscription, r]));
    expect(by.sub_dupNew?.action).toBe('excluded_by_owner');
    expect(by.sub_dupOld?.action).toBe('create_account');
    expect(by.sub_dupOld?.issues).not.toContain('email_com_varias_assinaturas_vivas');
  });

  it('assinatura excluída nunca concede direito, mesmo vinculada', async () => {
    await h.db.query(
      `insert into billing_migration_exclusions (stripe_subscription_id, livemode, reason)
       values ('sub_exclLinked', false, 'decisão do proprietário: ignorar na migração')`,
    );
    const user = await linkedSub('sub_exclLinked', 'cus_exclLinked', 'excl@example.com');
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);
  });
});

describe('revisão de acesso legado', () => {
  it('conceder, revogar e conceder temporário com expiração automática; tudo com histórico', async () => {
    const user = await seedUser(h, 'legacy@example.com');
    const [rev] = await h.db.query<{ id: string }>(
      `insert into billing_access_reviews (user_id, origin, category) values ($1, 'auditoria', 'so_unpaid') returning id`,
      [user],
    );
    const id = rev?.id ?? '';
    const actor = await seedUser(h, 'admin-legacy@example.com');
    // Nada é concedido só por estar na revisão.
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);

    const g = await h.db.transaction((tx) =>
      decideLegacyAccess(tx, {
        reviewId: id,
        decision: 'granted',
        reason: 'cliente antigo, cortesia',
        until: null,
        actor,
      }),
    );
    expect(g.ok).toBe(true);
    const apps = (await effectiveEntitlements(h.db, user)).map((e) => e.app).sort();
    expect(apps.length).toBeGreaterThan(1);
    const r = await h.db.transaction((tx) =>
      decideLegacyAccess(tx, {
        reviewId: id,
        decision: 'revoked',
        reason: 'revisão concluída: revogar',
        until: null,
        actor,
      }),
    );
    expect(r.ok).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);

    const until = new Date(Date.now() + 86_400_000);
    const t = await h.db.transaction((tx) =>
      decideLegacyAccess(tx, {
        reviewId: id,
        decision: 'granted_temporary',
        reason: 'trinta dias para assinar',
        until,
        actor,
      }),
    );
    expect(t.ok).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).not.toEqual([]);
    expect(await expireTimedGrants(h.db, new Date(until.getTime() + 1000))).toBeGreaterThan(0);
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);
    const [after] = await h.db.query<{ decision: string }>(
      `select decision from billing_access_reviews where id = $1`,
      [id],
    );
    expect(after?.decision).toBe('revoked');
    const hist = await h.db.query<{ action: string }>(
      `select action from billing_access_review_history where review_id = $1 order by id`,
      [id],
    );
    expect(hist.map((x) => x.action)).toEqual([
      'granted',
      'revoked',
      'granted_temporary',
      'revoked',
    ]);
  });

  it('liberação manual por ciclo; pausar suspende sem apagar; retomar reativa; nada de pagamento', async () => {
    const user = await seedUser(h, 'manual-cycle@example.com');
    const actor = await seedUser(h, 'admin-cycle@example.com');
    const [rev] = await h.db.query<{ id: string }>(
      `insert into billing_access_reviews (user_id, origin, category) values ($1, 'auditoria', 'sem_assinatura') returning id`,
      [user],
    );
    const id = rev?.id ?? '';
    const decide = (
      decision: Parameters<typeof decideLegacyAccess>[1]['decision'],
      cycle?: 'week' | 'month' | 'year' | 'unlimited',
    ) =>
      h.db.transaction((tx) =>
        decideLegacyAccess(tx, {
          reviewId: id,
          decision,
          reason: 'decisão do dono: conta manual',
          until: null,
          actor,
          ...(cycle ? { cycle } : {}),
        }),
      );
    expect((await decide('granted', 'month')).ok).toBe(true);
    const [r1] = await h.db.query<{
      decision: string;
      cycle: string;
      decision_until: string | null;
    }>(`select decision, cycle, decision_until from billing_access_reviews where id = $1`, [id]);
    expect(r1?.decision).toBe('granted');
    expect(r1?.cycle).toBe('month');
    const days = (new Date(r1?.decision_until ?? 0).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
    expect((await decide('paused')).ok).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).toEqual([]);
    const suspended = await h.db.query(
      `select 1 from entitlement_grants where source_id = $1 and status = 'suspended'`,
      [`review:${id}`],
    );
    expect(suspended.length).toBeGreaterThan(0);
    expect((await decide('resumed')).ok).toBe(true);
    expect(await effectiveEntitlements(h.db, user)).not.toEqual([]);
    expect((await decide('granted', 'unlimited')).ok).toBe(true);
    const [r2] = await h.db.query<{ decision_until: string | null }>(
      `select decision_until from billing_access_reviews where id = $1`,
      [id],
    );
    expect(r2?.decision_until).toBeNull();
    // Conta manual não tem aviso de cobrança (não segue as regras de pagamento).
    expect(await billingNotice(h.db, user)).toBeNull();
  });

  it('temporário exige data futura; revogar sem concessão falha', async () => {
    const user = await seedUser(h, 'legacy2@example.com');
    const [rev] = await h.db.query<{ id: string }>(
      `insert into billing_access_reviews (user_id, origin, category) values ($1, 'auditoria', 'sem_assinatura') returning id`,
      [user],
    );
    const base = { reviewId: rev?.id ?? '', reason: 'justificativa suficiente', actor: user };
    expect(
      (
        await h.db.transaction((tx) =>
          decideLegacyAccess(tx, { ...base, decision: 'granted_temporary', until: new Date(0) }),
        )
      ).error,
    ).toBe('invalid_until');
    expect(
      (
        await h.db.transaction((tx) =>
          decideLegacyAccess(tx, { ...base, decision: 'revoked', until: null }),
        )
      ).error,
    ).toBe('nothing_to_revoke');
  });
});

describe('aviso de cobrança às plataformas', () => {
  it('carência + recusa → payment_declined; pagamento confirmado limpa; disputa e pendente', async () => {
    const user = await linkedSub('sub_notice', 'cus_notice', 'notice@example.com');
    expect(await billingNotice(h.db, user)).toBeNull();
    await h.db.query(
      `update billing_subscriptions set access_status = 'grace', stripe_status = 'past_due',
          grace_until = to_timestamp($1) where stripe_subscription_id = 'sub_notice'`,
      [NOW + 7 * 86400],
    );
    expect((await billingNotice(h.db, user))?.kind).toBe('grace');
    const inv = (type: string, created: number) =>
      h.db.transaction((tx) =>
        applyEvent(
          tx,
          {
            id: `evt_${type.replace(/\W/g, '')}${created}`,
            object: 'event',
            type,
            livemode: false,
            created,
            data: {
              object: {
                id: 'in_notice',
                object: 'invoice',
                customer: 'cus_notice',
                subscription: 'sub_notice',
                status: type === 'invoice.paid' ? 'paid' : 'open',
                currency: 'brl',
                amount_due: 1990,
                amount_paid: type === 'invoice.paid' ? 1990 : 0,
              },
            },
          },
          opts,
        ),
      );
    await inv('invoice.payment_failed', NOW);
    expect((await billingNotice(h.db, user))?.kind).toBe('payment_declined');
    // A foto de direitos enviada às plataformas leva o aviso.
    const [ev] = await h.db.query<{ data: { billing: { kind: string } | null } }>(
      `select data from product_events where user_id = $1 and type = 'entitlements.update' order by id desc limit 1`,
      [user],
    );
    if (ev) expect(ev.data.billing?.kind).toBe('payment_declined');
    // Evento atrasado não sobrescreve um estado mais novo.
    await inv('invoice.paid', NOW + 60);
    await inv('invoice.payment_failed', NOW - 60);
    await h.db.query(
      `update billing_subscriptions set access_status = 'suspended' where stripe_subscription_id = 'sub_notice'`,
    );
    expect((await billingNotice(h.db, user))?.kind).toBe('past_due');
    await h.db.query(
      `update billing_subscriptions set access_status = 'active', dispute_hold = true where stripe_subscription_id = 'sub_notice'`,
    );
    expect((await billingNotice(h.db, user))?.kind).toBe('dispute');
    await h.db.query(
      `update billing_subscriptions set dispute_hold = false where stripe_subscription_id = 'sub_notice'`,
    );
    expect(await billingNotice(h.db, user)).toBeNull();
  });
});

describe('página pós-pagamento', () => {
  const api = (session: StripeObject): StripeApi => ({
    livemode: false,
    get: () => Promise.resolve(session),
    post: () => Promise.reject(new Error('não usado')),
    del: () => Promise.reject(new Error('não usado')),
  });
  const rt = (s: StripeObject) => ({ stripe: api(s), livemode: false, issuer: 'https://id.test' });

  it('só confirma pagamento com a sessão `complete` + `paid`; mostra o estado real da conta', async () => {
    expect(
      (
        await checkoutDoneState(
          h.db,
          rt({ livemode: false, mode: 'subscription', status: 'open', payment_status: 'unpaid' }),
          'cs_test_x',
        )
      ).kind,
    ).toBe('pending');
    expect(
      (
        await checkoutDoneState(
          h.db,
          rt({ livemode: false, mode: 'subscription', status: 'expired' }),
          'cs_test_x',
        )
      ).kind,
    ).toBe('expired');
    // Sessão de outro modo (Live num ambiente de teste) é recusada.
    expect(
      (
        await checkoutDoneState(
          h.db,
          rt({ livemode: true, mode: 'subscription', status: 'complete', payment_status: 'paid' }),
          'cs_test_x',
        )
      ).kind,
    ).toBe('unavailable');
    const paid = await checkoutDoneState(
      h.db,
      rt({
        livemode: false,
        mode: 'subscription',
        status: 'complete',
        payment_status: 'paid',
        customer: 'cus_notYet',
        customer_details: { email: 'buyer@example.com' },
      }),
      'cs_test_x',
    );
    expect(paid).toEqual({
      kind: 'paid',
      trial: false,
      account: 'preparing',
      email: 'pending',
      maskedEmail: maskEmail('buyer@example.com'),
    });
    expect(maskEmail('buyer@example.com')).not.toContain('buyer');
  });
});

describe('webhook do Core', () => {
  it('HANDLED_EVENTS é exatamente o que o processador trata', () => {
    const code = readFileSync(join(__dirname, '../src/billing/processor.ts'), 'utf8');
    const start = code.indexOf("case 'customer.subscription.created'");
    const cases = [...code.slice(start).matchAll(/case '([a-z_.]+)'/g)].map((m) => m[1]);
    expect([...new Set(cases)].sort()).toEqual([...HANDLED_EVENTS].sort());
  });

  it('só acrescenta eventos ao endpoint do Core e nunca toca em outro endpoint', async () => {
    const posts: { path: string; params: Record<string, unknown> }[] = [];
    const endpoints = [
      {
        id: 'we_core1',
        url: 'https://id.test/v1/stripe/webhook',
        status: 'enabled',
        enabled_events: ['invoice.paid'],
      },
      {
        id: 'we_wp1',
        url: 'https://wp.example/hook',
        status: 'enabled',
        enabled_events: ['invoice.paid'],
      },
    ];
    const api: StripeApi = {
      livemode: false,
      get: (path) =>
        Promise.resolve(
          path === '/v1/webhook_endpoints'
            ? ({ data: endpoints, has_more: false } as unknown as StripeObject)
            : (endpoints[0] as unknown as StripeObject),
        ),
      post: (path, params) => {
        posts.push({ path, params });
        return Promise.resolve({});
      },
      del: () => Promise.reject(new Error('não usado')),
    };
    const r = await addMissingCoreEvents(api, 'https://id.test');
    expect(r.endpointId).toBe('we_core1');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.path).toBe('/v1/webhook_endpoints/we_core1');
    const sent = posts[0]?.params.enabled_events as string[];
    expect(sent).toContain('invoice.paid');
    expect(new Set(sent)).toEqual(new Set(HANDLED_EVENTS));
  });
});

describe('resumo da assinatura (card Seu Passe)', () => {
  it('plano, valor, ciclo, renovação e faturas vêm do Core; excluída não aparece', async () => {
    const user = await linkedSub('sub_summary', 'cus_summary', 'summary@example.com');
    await h.db.query(
      `insert into billing_invoices (stripe_invoice_id, customer_id, livemode, stripe_subscription_id, status,
          currency, amount_due, amount_paid, last_event_created)
       values ('in_summary1', (select id from billing_customers where stripe_customer_id = 'cus_summary'), false,
               'sub_summary', 'paid', 'brl', 1990, 1990, 1)`,
    );
    const s = await subscriptionSummary(h.db, user);
    expect(s).toMatchObject({
      plan: 'Passe GamePro',
      status: 'active',
      amount: 1990,
      currency: 'brl',
      interval: 'month',
      cancel_at_period_end: false,
    });
    expect(s?.invoices).toEqual([expect.objectContaining({ amount: 1990, status: 'paid' })]);
    expect(JSON.stringify(s)).not.toMatch(/https?:/);
    await h.db.query(
      `insert into billing_migration_exclusions (stripe_subscription_id, livemode, reason)
       values ('sub_summary', false, 'teste: assinatura excluída pelo dono')`,
    );
    expect(await subscriptionSummary(h.db, user)).toBeNull();
  });
});
