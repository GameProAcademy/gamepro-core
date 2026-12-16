import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db.js';
import { effectiveEntitlements } from '../src/billing/entitlements.js';
import { storeEvent, stripeEventSchema, type StripeEvent } from '../src/billing/events.js';
import { expireGracePeriods, processPendingEvents } from '../src/billing/processor.js';
import { signStripePayload, verifyStripeSignature } from '../src/billing/signature.js';
import { deriveState } from '../src/billing/states.js';
import { createTestDb } from './pglite.js';
import {
  LIVE_PASS_PRODUCT,
  seedTestModePolicies,
  TEST_MODE_PASS_PRODUCT,
} from '../src/billing/catalog.js';

async function billingDb(): Promise<Db> {
  const db = await createTestDb();
  await seedTestModePolicies(db, 'test');
  return db;
}
import {
  seedPublicClient,
  seedUser,
  startHarness,
  WEBHOOK_SECRET,
  type Harness,
} from './harness.js';

// Espelho de teste do Passe CS2 PRO (políticas só de teste, semeadas por seedTestModePolicies).
const PASSE = TEST_MODE_PASS_PRODUCT;
const PRICE = 'price_1M9eqDH3Z2Dy2a3YN7Fjt2iB';
// unix (segundos), uma hora atrás: eventos ficam vencidos para o processador (next_attempt_at = now()).
const T0 = Math.floor(Date.now() / 1000) - 3600;
let seq = 0;

function event(
  type: string,
  object: Record<string, unknown>,
  created = T0,
  livemode = false,
): StripeEvent {
  seq += 1;
  return stripeEventSchema.parse({
    id: `evt_test${seq}x${created}`,
    object: 'event',
    type,
    livemode,
    created,
    api_version: '2025-01-27.acacia',
    data: { object },
  });
}

function subscription(id: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    object: 'subscription',
    customer: 'cus_A1',
    status,
    currency: 'brl',
    cancel_at_period_end: false,
    canceled_at: null,
    metadata: { gamepro_origin: 'core' },
    items: {
      data: [
        { price: { id: PRICE, product: PASSE }, quantity: 1, current_period_end: T0 + 30 * 86_400 },
      ],
    },
    ...extra,
  };
}

const checkout = (ref: string | null, customer = 'cus_A1', email = 'player@example.com') => ({
  id: `cs_test_${customer}`,
  object: 'checkout.session',
  mode: 'subscription',
  customer,
  subscription: 'sub_A1',
  client_reference_id: ref,
  customer_details: { email },
});

async function newUser(db: Db, email: string): Promise<string> {
  const [u] = await db.query<{ id: string }>('insert into users default values returning id');
  await db.query(
    `insert into user_emails (user_id, email, email_normalized, is_primary, verified_at)
     values ($1, $2, $2, true, now())`,
    [u?.id ?? '', email],
  );
  return u?.id ?? '';
}

async function feed(db: Db, events: StripeEvent[], at?: Date) {
  for (const e of events) await storeEvent(db, e);
  const now = at ?? new Date();
  return processPendingEvents(db, { graceDays: 7, now: () => now });
}

describe('assinatura do webhook Stripe', () => {
  const body = Buffer.from('{"id":"evt_1"}');
  it('aceita assinatura correta e rejeita segredo errado, corpo alterado, replay e cabeçalho ausente', () => {
    const header = signStripePayload(body.toString(), WEBHOOK_SECRET, T0);
    expect(verifyStripeSignature(body, header, [WEBHOOK_SECRET], T0 + 10)).toBe(true);
    expect(verifyStripeSignature(body, header, ['whsec_outro'], T0)).toBe(false);
    expect(verifyStripeSignature(Buffer.from('{"id":"evt_2"}'), header, [WEBHOOK_SECRET], T0)).toBe(
      false,
    );
    expect(verifyStripeSignature(body, header, [WEBHOOK_SECRET], T0 + 301)).toBe(false);
    expect(verifyStripeSignature(body, undefined, [WEBHOOK_SECRET], T0)).toBe(false);
    expect(verifyStripeSignature(body, `t=${T0},v1=zz`, [WEBHOOK_SECRET], T0)).toBe(false);
  });
  it('rotação: qualquer um dos segredos configurados vale', () => {
    const header = signStripePayload(body.toString(), 'whsec_novo', T0);
    expect(verifyStripeSignature(body, header, [WEBHOOK_SECRET, 'whsec_novo'], T0)).toBe(true);
  });
});

describe('mapa de estados', () => {
  const at = new Date(T0 * 1000);
  const day = 86_400_000;
  it('separa Stripe, financeiro e acesso', () => {
    expect(deriveState('active', null, at, at, 7)).toMatchObject({
      financial: 'paid',
      access: 'active',
    });
    expect(deriveState('trialing', null, at, at, 7)).toMatchObject({
      financial: 'trial',
      access: 'active',
    });
    expect(deriveState('incomplete', null, at, at, 7)).toMatchObject({
      financial: 'pending',
      access: 'none',
    });
    expect(deriveState('unpaid', null, at, at, 7)).toMatchObject({
      financial: 'unpaid',
      access: 'suspended',
    });
    expect(deriveState('paused', null, at, at, 7)).toMatchObject({ access: 'suspended' });
    expect(deriveState('canceled', null, at, at, 7)).toMatchObject({
      financial: 'canceled',
      access: 'ended',
    });
    expect(deriveState('incomplete_expired', null, at, at, 7)).toMatchObject({ access: 'ended' });
  });
  it('past_due: carência de 7 dias contada da primeira falha, depois suspenso', () => {
    const first = deriveState('past_due', null, at, at, 7);
    expect(first.access).toBe('grace');
    expect(first.graceUntil?.getTime()).toBe(at.getTime() + 7 * day);
    const later = deriveState(
      'past_due',
      first.pastDueSince,
      new Date(at.getTime() + 3 * day),
      new Date(at.getTime() + 3 * day),
      7,
    );
    expect(later.pastDueSince).toEqual(at); // não reinicia a carência
    expect(deriveState('past_due', at, at, new Date(at.getTime() + 7 * day), 7).access).toBe(
      'suspended',
    );
  });
});

describe('processamento de eventos', () => {
  it('assinatura sem vínculo não concede nada; checkout com GamePro ID vincula e concede All Access', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'player@example.com');
    await feed(db, [event('customer.subscription.created', subscription('sub_A1', 'active'))]);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    await feed(db, [event('checkout.session.completed', checkout(user), T0 + 1)]);
    const ents = await effectiveEntitlements(db, user);
    expect(ents.map((e) => `${e.app}:${e.entitlement}:${e.status}`).sort()).toEqual([
      'academy:all_access:active',
      'community:all_access:active',
      'cs2pro:all_access:active',
    ]);
    const [link] = await db.query<{ method: string; status: string }>(
      'select method, status from billing_customer_links',
    );
    expect(link).toEqual({ method: 'checkout', status: 'linked' });
    const [aud] = await db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'billing.customer.link'`,
    );
    expect(aud?.n).toBe(1);
    await db.close();
  });

  it('e-mail igual ao de uma conta existente NÃO vincula (sem tomada de conta): fica pending, sem acesso', async () => {
    const db = await billingDb();
    const victim = await newUser(db, 'victim@example.com');
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(null, 'cus_A1', 'victim@example.com'), T0 + 1),
    ]);
    const [c] = await db.query<{ link_status: string; user_id: string | null }>(
      'select link_status, user_id from billing_customers',
    );
    expect(c).toEqual({ link_status: 'pending', user_id: null });
    expect(await effectiveEntitlements(db, victim)).toEqual([]);
    await db.close();
  });

  it('cliente já vinculado a A e checkout com B → conflict; A mantém o vínculo e B não ganha acesso', async () => {
    const db = await billingDb();
    const a = await newUser(db, 'a@example.com');
    const b = await newUser(db, 'b@example.com');
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(a), T0 + 1),
      event('checkout.session.completed', { ...checkout(b), id: 'cs_test_second' }, T0 + 2),
    ]);
    const [c] = await db.query<{ link_status: string; user_id: string | null }>(
      'select link_status, user_id from billing_customers',
    );
    // A mantém o vínculo e o acesso; o conflito fica registrado para revisão do Admin.
    expect(c).toEqual({ link_status: 'linked', user_id: a });
    expect(await effectiveEntitlements(db, a)).toHaveLength(3);
    expect(await effectiveEntitlements(db, b)).toEqual([]);
    const [conflict] = await db.query<{ n: number }>(
      `select count(*)::int as n from billing_customer_links where status = 'conflict'`,
    );
    expect(conflict?.n).toBe(1);
    await db.close();
  });

  it('idempotência: o mesmo evento gravado duas vezes é aplicado uma vez', async () => {
    const db = await billingDb();
    const e = event('customer.subscription.created', subscription('sub_A1', 'active'));
    expect(await storeEvent(db, e)).toBe('stored');
    expect(await storeEvent(db, e)).toBe('duplicate');
    await processPendingEvents(db, { graceDays: 7 });
    const [h] = await db.query<{ n: number }>(
      'select count(*)::int as n from billing_subscription_history',
    );
    expect(h?.n).toBe(1);
    await db.close();
  });

  it('fora de ordem: evento antigo chegando depois não sobrescreve estado novo', async () => {
    const db = await billingDb();
    await feed(db, [
      event('customer.subscription.updated', subscription('sub_A1', 'canceled'), T0 + 100),
    ]);
    await feed(db, [
      event('customer.subscription.updated', subscription('sub_A1', 'active'), T0 + 50),
    ]);
    const [s] = await db.query<{ stripe_status: string }>(
      'select stripe_status from billing_subscriptions',
    );
    expect(s?.stripe_status).toBe('canceled');
    await db.close();
  });

  it('past_due mantém acesso em carência; após 7 dias o job suspende; pagamento reativa', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'p@example.com');
    const day = 86_400;
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(user), T0 + 1),
      event('customer.subscription.updated', subscription('sub_A1', 'past_due'), T0 + 2),
    ]);
    let ents = await effectiveEntitlements(db, user);
    expect(ents.every((e) => e.status === 'grace')).toBe(true);
    expect(ents).toHaveLength(3);
    expect(await expireGracePeriods(db, new Date((T0 + 2 + 6 * day) * 1000))).toBe(0);
    expect(await expireGracePeriods(db, new Date((T0 + 2 + 7 * day) * 1000))).toBe(1);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    const [g] = await db.query<{ status: string }>(
      `select distinct status from entitlement_grants`,
    );
    expect(g?.status).toBe('suspended');
    await feed(db, [
      event('customer.subscription.updated', subscription('sub_A1', 'active'), T0 + 8 * day),
    ]);
    ents = await effectiveEntitlements(db, user);
    expect(ents.map((e) => e.status)).toEqual(['active', 'active', 'active']);
    const hist = await db.query<{ to_status: string }>(
      `select h.to_status from entitlement_history h join entitlement_grants g on g.id = h.grant_id
        where g.app_key = 'cs2pro' order by h.id`,
    );
    expect(hist.map((r) => r.to_status)).toEqual(['active', 'grace', 'suspended', 'active']);
    await db.close();
  });

  it('cancelamento encerra o acesso (expired) e mantém o histórico', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'c@example.com');
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(user), T0 + 1),
      event(
        'customer.subscription.deleted',
        subscription('sub_A1', 'canceled', { canceled_at: T0 + 5 }),
        T0 + 5,
      ),
    ]);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    const rows = await db.query<{ status: string }>('select status from entitlement_grants');
    expect(rows.every((r) => r.status === 'expired')).toBe(true);
    await db.close();
  });

  it('cancelar no fim do período mantém acesso até lá', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'e@example.com');
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(user), T0 + 1),
      event(
        'customer.subscription.updated',
        subscription('sub_A1', 'active', { cancel_at_period_end: true }),
        T0 + 2,
      ),
    ]);
    const ents = await effectiveEntitlements(db, user);
    expect(ents.map((e) => e.status)).toEqual(['active', 'active', 'active']);
    expect(ents[0]?.endsAt).toBe(new Date((T0 + 30 * 86_400) * 1000).toISOString());
    await db.close();
  });

  it('produto sem política de acesso não concede nada; conta suspensa não tem direitos vigentes', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'n@example.com');
    const other = subscription('sub_A1', 'active', {
      items: {
        data: [{ price: { id: 'price_other1', product: 'prod_semPolitica' }, quantity: 1 }],
      },
    });
    await feed(db, [
      event('customer.subscription.created', other),
      event('checkout.session.completed', checkout(user), T0 + 1),
    ]);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    await feed(db, [
      event('customer.subscription.updated', subscription('sub_A1', 'active'), T0 + 2),
    ]);
    expect(await effectiveEntitlements(db, user)).toHaveLength(3);
    await db.query(`update users set status = 'suspended' where id = $1`, [user]);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    await db.close();
  });

  it('fatura, reembolso e disputa são registrados; disputa não altera acesso', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'd@example.com');
    await feed(db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(user), T0 + 1),
      event(
        'invoice.paid',
        {
          id: 'in_1',
          customer: 'cus_A1',
          subscription: 'sub_A1',
          status: 'paid',
          currency: 'brl',
          amount_due: 1990,
          amount_paid: 1990,
          billing_reason: 'subscription_create',
        },
        T0 + 2,
      ),
      event(
        'charge.refunded',
        {
          id: 'ch_1',
          refunds: {
            data: [
              {
                id: 're_1',
                charge: 'ch_1',
                status: 'succeeded',
                currency: 'brl',
                amount: 1990,
                reason: null,
              },
            ],
          },
        },
        T0 + 3,
      ),
      event(
        'charge.dispute.created',
        {
          id: 'dp_1',
          charge: 'ch_1',
          status: 'needs_response',
          currency: 'brl',
          amount: 1990,
          reason: 'fraudulent',
        },
        T0 + 4,
      ),
    ]);
    const [counts] = await db.query<{ inv: number; re: number; dp: number }>(
      `select (select count(*) from billing_invoices)::int as inv, (select count(*) from billing_refunds)::int as re,
              (select count(*) from billing_disputes)::int as dp`,
    );
    expect(counts).toEqual({ inv: 1, re: 1, dp: 1 });
    expect(await effectiveEntitlements(db, user)).toHaveLength(3);
    await db.close();
  });

  it('evento inválido: falha com backoff, desfaz efeitos parciais e vira dead-letter sem perder o payload', async () => {
    const db = await billingDb();
    const bad = event('customer.subscription.updated', {
      id: 'sub_BAD',
      customer: 'cus_A1',
      status: 'weird',
      items: { data: [] },
    });
    await storeEvent(db, bad);
    let now = new Date();
    for (let i = 0; i < 3; i++) {
      const r = await processPendingEvents(db, { graceDays: 7, now: () => now, maxAttempts: 3 });
      expect(r.failed).toBe(1);
      now = new Date(now.getTime() + 7 * 3_600_000);
    }
    const [row] = await db.query<{
      status: string;
      attempts: number;
      has_payload: boolean;
      last_error: string;
    }>(
      `select status, attempts, payload ? 'data' as has_payload, last_error from stripe_webhook_events`,
    );
    expect(row).toMatchObject({ status: 'dead', attempts: 3, has_payload: true });
    const [c] = await db.query<{ n: number }>('select count(*)::int as n from billing_customers');
    expect(c?.n).toBe(0); // savepoint desfez o upsert parcial
    await db.close();
  });

  it('modo isolado: produto Live em assinatura de teste não concede nada; semear políticas de teste em Live é recusado', async () => {
    const db = await billingDb();
    const user = await newUser(db, 'iso@example.com');
    const liveProductInTest = subscription('sub_A1', 'active', {
      items: { data: [{ price: { id: PRICE, product: LIVE_PASS_PRODUCT }, quantity: 1 }] },
    });
    await feed(db, [
      event('customer.subscription.created', liveProductInTest),
      event('checkout.session.completed', checkout(user), T0 + 1),
    ]);
    expect(await effectiveEntitlements(db, user)).toEqual([]);
    await expect(seedTestModePolicies(db, 'live')).rejects.toThrow(/proibidas/);
    // Assinatura Live do produto de teste também não concede (política de teste é livemode=false).
    const db2 = await billingDb();
    const u2 = await newUser(db2, 'iso2@example.com');
    await feed(db2, [
      event('customer.subscription.created', subscription('sub_L1', 'active'), T0, true),
      event('checkout.session.completed', checkout(u2), T0 + 1, true),
    ]);
    expect(await effectiveEntitlements(db2, u2)).toEqual([]);
    await db.close();
    await db2.close();
  });

  it('tipos não tratados ficam como ignored', async () => {
    const db = await billingDb();
    const r = await feed(db, [event('payout.paid', { id: 'po_1' })]);
    expect(r).toEqual({ processed: 0, ignored: 1, failed: 0 });
    await db.close();
  });
});

describe('HTTP: webhook e APIs /v1/me', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
    await seedTestModePolicies(h.db, 'test');
  });
  afterAll(async () => {
    await h.close();
  });

  const post = (body: string, signature?: string) =>
    fetch(`${h.base}/v1/stripe/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(signature ? { 'stripe-signature': signature } : {}),
      },
      body,
    });

  it('webhook: assinatura inválida 400; válida 200; duplicado 200 sem nova linha; modo Live recusado', async () => {
    const e = event(
      'customer.subscription.created',
      subscription('sub_H1', 'active', { customer: 'cus_H1' }),
    );
    const body = JSON.stringify(e);
    const now = Math.floor(Date.now() / 1000);
    expect((await post(body)).status).toBe(400);
    expect((await post(body, signStripePayload(body, 'whsec_errado', now))).status).toBe(400);
    const ok = await post(body, signStripePayload(body, WEBHOOK_SECRET, now));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ received: true, duplicate: false });
    const dup = await post(body, signStripePayload(body, WEBHOOK_SECRET, now));
    expect(await dup.json()).toEqual({ received: true, duplicate: true });
    const live = JSON.stringify(
      event('customer.subscription.created', subscription('sub_H2', 'active'), T0, true),
    );
    const res = await post(live, signStripePayload(live, WEBHOOK_SECRET, now));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'wrong_mode' });
    const [n] = await h.db.query<{ n: number }>(
      'select count(*)::int as n from stripe_webhook_events',
    );
    expect(n?.n).toBe(1);
  });

  it('/v1/me/entitlements e /v1/me/subscriptions exigem Bearer válido e só mostram o próprio usuário', async () => {
    expect((await fetch(`${h.base}/v1/me/entitlements`)).status).toBe(401);
    expect(
      (await fetch(`${h.base}/v1/me/entitlements`, { headers: { authorization: 'Bearer nada' } }))
        .status,
    ).toBe(401);
    await seedPublicClient(h);
    const user = await seedUser(h, 'api@example.com');
    const other = await seedUser(h, 'other@example.com');
    await feed(h.db, [
      event('customer.subscription.created', subscription('sub_A1', 'active')),
      event('checkout.session.completed', checkout(user), T0 + 1),
    ]);
    const client = await h.core.provider.Client.find('cs2pro-web');
    if (!client) throw new Error('client');
    const mint = async (accountId: string) =>
      new h.core.provider.AccessToken({
        accountId,
        client,
        scope: 'openid',
        grantId: 'test-grant',
        gty: 'authorization_code',
      }).save();
    const res = await fetch(`${h.base}/v1/me/entitlements`, {
      headers: { authorization: `Bearer ${await mint(user)}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { user: string; entitlements: { app: string }[] };
    expect(body.user).toBe(user);
    expect(body.entitlements.map((e) => e.app)).toEqual(['academy', 'community', 'cs2pro']);
    const subs = await fetch(`${h.base}/v1/me/subscriptions`, {
      headers: { authorization: `Bearer ${await mint(user)}` },
    });
    const sb = (await subs.json()) as {
      subscriptions: {
        id: string;
        products: string[];
        plan_type: string | null;
        legacy_status: string;
      }[];
    };
    expect(sb.subscriptions).toMatchObject([
      { id: 'sub_A1', products: [PASSE], plan_type: null, legacy_status: 'active' },
    ]);
    const otherRes = await fetch(`${h.base}/v1/me/entitlements`, {
      headers: { authorization: `Bearer ${await mint(other)}` },
    });
    expect(((await otherRes.json()) as { entitlements: unknown[] }).entitlements).toEqual([]);
    // Conta suspensa: token deixa de valer para a API.
    const token = await mint(user);
    await h.db.query(`update users set status = 'suspended' where id = $1`, [user]);
    expect(
      (
        await fetch(`${h.base}/v1/me/entitlements`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(401);
  });
});
