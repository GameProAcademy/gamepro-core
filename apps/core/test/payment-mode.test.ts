/**
 * Missão 4.0 — Pagamento Global — Liga/Desliga: fonte única no Core, decisão no servidor (cadastro, cadastro
 * FACEIT e checkout), login preservado, histórico auditado e aviso assinado às plataformas.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCheckout } from '../src/billing/checkout.js';
import {
  getPaymentMode,
  resetPaymentModeCache,
  setPaymentMode,
} from '../src/billing/payment-mode.js';
import {
  deliverDueEvents,
  jwksSigner,
  provisionEntitledUsers,
} from '../src/identity/platform-accounts.js';
import {
  Browser,
  PASSWORD,
  authorizeUrl,
  location,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
let admin: string;

beforeAll(async () => {
  h = await startHarness();
  await seedPublicClient(h);
  admin = await seedUser(h, 'pm-admin@example.com');
  await seedUser(h, 'pm-known@example.com');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(() => resetPaymentModeCache());

async function openInteraction() {
  const browser = new Browser(h.base);
  const res = await browser.request(
    authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
  );
  const loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  return { browser, uid, loc };
}

const signup = (email: string) => ({
  terms: 'on',
  displayName: 'Pessoa Teste',
  gameNick: 'Nick99',
  email,
  password: 'uma-senha-bem-longa-e-segura',
  locale: 'pt-BR',
});

describe('Pagamento Global — Liga/Desliga', () => {
  it('estado inicial da migration é o real de hoje (gratuito)', async () => {
    expect(await getPaymentMode(h.db, { fresh: true })).toBe('free');
  });

  it('troca exige justificativa; registra histórico; avisa cada plataforma uma vez; repetir não muda nada', async () => {
    await h.db.query(
      `update oauth_clients set events_uri = 'http://127.0.0.1:9/events' where client_id = 'cs2pro-web'`,
    );
    const bad = await setPaymentMode(h.db, { mode: 'paid', actor: admin, reason: 'curta' });
    expect(bad).toMatchObject({ ok: false, error: 'reason_required', mode: 'free' });

    const r = await setPaymentMode(h.db, {
      mode: 'paid',
      actor: admin,
      reason: 'ativação comercial Live',
    });
    expect(r).toMatchObject({ ok: true, changed: true, previous: 'free', mode: 'paid' });
    expect(r.notified).toBeGreaterThan(0);
    const ev = await h.db.query<{
      user_id: string | null;
      data: { payment_mode: string; version: string };
    }>(
      `select user_id, data from product_events where type = 'commercial.mode' order by id desc limit 1`,
    );
    expect(ev[0]?.user_id).toBeNull();
    expect(ev[0]?.data.payment_mode).toBe('paid');
    expect(ev[0]?.data.version).toBe(r.version);

    const again = await setPaymentMode(h.db, {
      mode: 'paid',
      actor: admin,
      reason: 'repetição sem efeito',
    });
    expect(again).toMatchObject({ changed: false, notified: 0 });
    const hist = await h.db.query<{ previous_mode: string; new_mode: string; result: string }>(
      `select previous_mode, new_mode, result from billing_payment_mode_history order by id`,
    );
    expect(hist).toEqual([{ previous_mode: 'free', new_mode: 'paid', result: 'changed' }]);
    expect(await getPaymentMode(h.db)).toBe('paid');
  });

  it('aviso de plataforma é entregue assinado sem pessoa (sub do Core)', async () => {
    const seen: string[] = [];
    const fetchImpl = ((_url: string, init?: RequestInit) => {
      seen.push(String(init?.body ?? ''));
      return Promise.resolve(new Response(JSON.stringify({ result: 'updated' }), { status: 200 }));
    }) as typeof fetch;
    const signer = await jwksSigner(h.base, h.env.OIDC_JWKS);
    const delivered = await deliverDueEvents(h.db, signer, { fetchImpl });
    expect(delivered).toBeGreaterThan(0);
    expect(seen.some((b) => b.startsWith('event_token='))).toBe(true);
    const [row] = await h.db.query<{ status: string }>(
      `select status from product_events where type = 'commercial.mode' order by id desc limit 1`,
    );
    expect(row?.status).toBe('delivered');
  });

  it('modo pago: cadastro público e por URL direta recusados no servidor; login continua', async () => {
    await setPaymentMode(h.db, {
      mode: 'paid',
      actor: admin,
      reason: 'garantir modo pago no teste',
    });
    const { browser, uid, loc } = await openInteraction();
    // Cadastro pedido pela landing page: direto para os planos, no idioma, sem tela intermediária.
    const reg = await browser.request(`${loc}?mode=register`, {
      headers: { 'accept-language': 'es' },
    });
    expect(reg.status).toBe(303);
    expect(location(reg)).toBe('/subscribe?lang=es');
    const login = await (await browser.request(loc)).text();
    expect(login).toContain('data-subscribe-cta');
    expect(login).toContain(`action="/interaction/${uid}/login"`);
    const res = await browser.post(`/interaction/${uid}/register`, signup('nova-paga@example.com'));
    expect(res.status).toBe(403);
    const made = await h.db.query(
      `select 1 from user_emails where email_normalized = 'nova-paga@example.com'`,
    );
    expect(made).toHaveLength(0);
    const ok = await browser.post(`/interaction/${uid}/login`, {
      email: 'pm-known@example.com',
      password: PASSWORD,
    });
    expect(ok.status).toBe(303);
  });

  it('chave ida e volta: gratuito → formulário em toda entrada; pago → planos em toda entrada', async () => {
    // Segue os redirecionamentos como o navegador de um visitante novo.
    const follow = async (start: string) => {
      const b = new Browser(h.base);
      let path = start;
      for (let i = 0; i < 10; i++) {
        const res = await b.request(path);
        if (res.status !== 302 && res.status !== 303) return { path, html: await res.text() };
        path = location(res);
      }
      throw new Error(`redirecionamento sem fim: ${start}`);
    };
    // Botão de cadastro da plataforma/landing (gp_mode), atalho do ID e link direto dos planos.
    const app = authorizeUrl({
      client_id: 'cs2pro-web',
      code_challenge: pkcePair().challenge,
      gp_mode: 'register',
    });
    for (const mode of ['free', 'paid', 'free', 'paid'] as const) {
      await setPaymentMode(h.db, { mode, actor: admin, reason: 'teste de ida e volta da chave' });
      for (const start of [app, '/register?lang=pt-BR', '/subscribe?lang=pt-BR']) {
        const r = await follow(start);
        if (mode === 'free') {
          expect(r.html).toMatch(/action="\/interaction\/[^"]+\/register"/);
          expect(r.html).not.toContain('data-subscribe-page');
        } else {
          expect(r.path).toContain('/subscribe?lang=');
          expect(r.html).toContain('data-subscribe-page');
          expect(r.html).not.toMatch(/action="\/interaction\/[^"]+\/register"/);
        }
      }
    }
  });

  it('modo gratuito: cadastro volta; checkout recusado no servidor; nada financeiro muda', async () => {
    const subsBefore = await h.db.query(`select count(*)::int as n from billing_subscriptions`);
    const r = await setPaymentMode(h.db, {
      mode: 'free',
      actor: admin,
      reason: 'voltar ao modo gratuito',
    });
    expect(r).toMatchObject({ changed: true, previous: 'paid', mode: 'free' });
    const { browser, uid, loc } = await openInteraction();
    await browser.request(`${loc}?mode=register`);
    const res = await browser.post(
      `/interaction/${uid}/register`,
      signup('nova-gratis@example.com'),
    );
    expect(res.status).toBe(303);
    const fakeStripe = {
      livemode: false,
      get: () => Promise.reject(new Error('não deve chamar a Stripe')),
      post: () => Promise.reject(new Error('não deve chamar a Stripe')),
      del: () => Promise.reject(new Error('não deve chamar a Stripe')),
    };
    const co = await createCheckout(
      h.db,
      { stripe: fakeStripe, livemode: false, issuer: h.base },
      { userId: null, email: null, priceId: 'price_qualquer', locale: 'pt-BR' },
    );
    expect(co).toEqual({ ok: false, reason: 'free_mode' });
    const subsAfter = await h.db.query(`select count(*)::int as n from billing_subscriptions`);
    expect(subsAfter).toEqual(subsBefore);
  });

  it('endpoint público informa o modo', async () => {
    const res = await fetch(`${h.base}/v1/commercial`);
    expect(await res.json()).toEqual({ payment_mode: 'free', signup: 'open' });
  });
});

describe('contas criadas pelo billing ganham conta nas plataformas e a foto dos direitos', () => {
  it('direito vivo sem conta na plataforma → pedido de conta; conta criada → foto dos direitos de novo', async () => {
    const user = await seedUser(h, 'pm-billing-user@example.com');
    const [app] = await h.db.query<{ app_key: string }>(
      `select application_key as app_key from oauth_clients where client_id = 'cs2pro-web'`,
    );
    const appKey = app?.app_key ?? 'cs2pro';
    await h.db.query(`delete from user_product_accounts where user_id = $1`, [user]);
    await h.db.query(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status)
       values ($1, $2, 'all_access', 'manual', 'teste-provisao', 'active')`,
      [user, appKey],
    );
    expect(await provisionEntitledUsers(h.db)).toBeGreaterThan(0);
    // Idempotente: o pedido grava a conta esperada e não se repete.
    expect(await provisionEntitledUsers(h.db)).toBe(0);
    const signer = await jwksSigner(h.base, h.env.OIDC_JWKS);
    const fetchImpl = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ result: 'created' }), { status: 200 }),
      )) as typeof fetch;
    await deliverDueEvents(h.db, signer, { fetchImpl, userId: user });
    const evs = await h.db.query<{ type: string; status: string }>(
      `select type, status from product_events where user_id = $1 order by id`,
      [user],
    );
    expect(evs.map((e) => e.type)).toEqual(['account.provision', 'entitlements.update']);
    expect(evs[0]?.status).toBe('delivered');
  });
});
