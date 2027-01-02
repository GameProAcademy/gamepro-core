/**
 * Pedido do dono de 21/12/2026: portão de acesso pago no login, conta admin protegida e página /subscribe.
 *  - modo pago + sem Passe vigente → nenhum code; página com o motivo e ida automática para /subscribe;
 *  - Passe ativo, carência ou liberação manual → entra normalmente;
 *  - conta admin (super_admin) → acesso eterno sem grant, não desativa/exclui plataforma, não é bloqueada;
 *  - /subscribe pública: cards Mensal/Anual lado a lado, alternador anual, uma dobra, 5 idiomas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessEndedReason, paidAccessBlocked } from '../src/billing/access-gate.js';
import { accessLabels } from '../src/billing/account-routes.js';
import { effectiveEntitlements } from '../src/billing/entitlements.js';
import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { grantRole } from '../src/billing/rbac.js';
import {
  Browser,
  PASSWORD,
  authorizeUrl,
  location,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
let planId = '';
let none: string;
let paying: string;
let grace: string;
let admin: string;

async function grant(userId: string, status: 'active' | 'grace' | 'expired', source = 'manual') {
  await h.db.query(
    `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, starts_at)
     values ($1, 'cs2pro', 'all_access', $2, $3, $4, now() - interval '1 day')`,
    [userId, source, `test:${userId}:${status}`, status],
  );
}

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid' });
  resetPaymentModeCache();
  await seedPublicClient(h);
  const [plan] = await h.db.query<{ id: string }>(
    `select id from gamepro_plans where slug = 'passe'`,
  );
  planId = plan?.id ?? '';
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
  await h.db.query(
    `insert into billing_products (stripe_product_id, livemode, name, active) values ('prod_gate', false, 'Passe', true)
     on conflict (stripe_product_id) do nothing`,
  );
  for (const [price, interval, amount] of [
    ['price_gateM', 'month', 1990],
    ['price_gateY', 'year', 19990],
  ] as const) {
    await h.db.query(
      `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
          recurring_interval, recurring_interval_count, active, checkout_enabled, nickname)
       values ($1, 'prod_gate', false, 'brl', $3, $2, 1, true, true, 'Real / Brasil')`,
      [price, interval, amount],
    );
    await h.db.query(
      `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id, market) values ($1, false, $2, 'BR')`,
      [price, planId],
    );
  }
  none = await seedUser(h, 'gate-none@example.com');
  paying = await seedUser(h, 'gate-paying@example.com');
  grace = await seedUser(h, 'gate-grace@example.com');
  admin = await seedUser(h, 'gate-admin@example.com');
  await grant(paying, 'active');
  await grant(grace, 'grace');
  await grant(none, 'expired', 'legacy_review');
  await grantRole(h.db, admin, 'super_admin', null);
});
afterAll(async () => {
  await h?.close();
});

async function loginUntilConsent(email: string) {
  const browser = new Browser(h.base);
  let res = await browser.request(
    authorizeUrl({
      client_id: 'cs2pro-web',
      code_challenge: pkcePair().challenge,
      state: 'st-gate',
    }),
  );
  let loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await browser.request(loc);
  res = await browser.post(`/interaction/${uid}/login`, { email, password: PASSWORD });
  expect(res.status).toBe(303);
  loc = location(res);
  for (let i = 0; i < 6 && res.status === 303 && !loc.startsWith('http://localhost:5173'); i++) {
    res = await browser.request(loc);
    if (res.status === 303) loc = location(res);
  }
  return { browser, res, loc };
}

// A moeda vem do país de quem visita.
const BR = { 'cf-ipcountry': 'BR' };

describe('Portão de acesso pago no login', () => {
  it('sem Passe vigente: nenhum code; mostra o motivo e segue sozinha para /subscribe', async () => {
    expect(await paidAccessBlocked(h.db, none, 'cs2pro')).toBe(true);
    expect(await accessEndedReason(h.db, none)).toBe('manual');
    const { res } = await loginUntilConsent('gate-none@example.com');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-access-ended="manual"');
    expect(html).toMatch(
      /http-equiv="refresh" content="8;url=\/subscribe\?lang=[^"]+&amp;from=cs2pro"/,
    );
    expect(html).toContain('data-subscribe-redirect');
    const [row] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'auth.paid_access' and actor_user_id = $1`,
      [none],
    );
    expect(row?.n).toBe(1);
  });

  it('Passe ativo e carência entram normalmente (o app cuida do popup e do bloqueio de demos)', async () => {
    for (const email of ['gate-paying@example.com', 'gate-grace@example.com']) {
      const { code } = await loginAndGetCode(h, new Browser(h.base), {
        challenge: pkcePair().challenge,
        email,
      });
      expect(code).toBeTruthy();
    }
    expect(await paidAccessBlocked(h.db, grace, 'cs2pro')).toBe(false);
  });

  it('conta admin: acesso eterno sem grant, sem prazo, em todos os produtos do catálogo', async () => {
    const ents = await effectiveEntitlements(h.db, admin);
    expect(ents.map((e) => `${e.app}:${e.entitlement}`)).toEqual(
      expect.arrayContaining(['cs2pro:all_access', 'academy:all_access', 'academy:bonus_content']),
    );
    expect(
      ents.every((e) => e.status === 'active' && e.endsAt === null && e.sources.includes('admin')),
    ).toBe(true);
    const { code } = await loginAndGetCode(h, new Browser(h.base), {
      challenge: pkcePair().challenge,
      email: 'gate-admin@example.com',
    });
    expect(code).toBeTruthy();
  });

  it('acessos liberados: sem o bônus da Academy e com o Lobby uma vez só', async () => {
    const ents = await effectiveEntitlements(h.db, admin);
    const labels = accessLabels('pt-BR', [...ents, { app: 'lobby', entitlement: 'all_access' }]);
    expect(labels.sort()).toEqual([
      'CS2 INSIGHTS · Acesso completo',
      'GamePro Academy · Acesso completo',
      'Lobby GamePro · Acesso completo',
    ]);
  });

  it('produto fora do catálogo e modo gratuito não bloqueiam', async () => {
    expect(await paidAccessBlocked(h.db, none, 'gamepro-account')).toBe(false);
    await h.db.query(`update billing_settings set value = '"free"' where key = 'payment_mode'`);
    resetPaymentModeCache();
    expect(await paidAccessBlocked(h.db, none, 'cs2pro')).toBe(false);
    await h.db.query(`update billing_settings set value = '"paid"' where key = 'payment_mode'`);
    resetPaymentModeCache();
  });
});

describe('Conta admin protegida', () => {
  it('não desativa nem exclui a própria conta nas plataformas', async () => {
    await h.db.query(
      `update oauth_clients set events_uri = 'http://127.0.0.1:9/events' where client_id = 'cs2pro-web'`,
    );
    const { browser } = await loginUntilConsent('gate-admin@example.com');
    await h.db.query(
      `insert into user_product_accounts (user_id, app_key, status) values ($1, 'cs2pro', 'active')
       on conflict do nothing`,
      [admin],
    );
    const panel = await (await browser.request('/account/platforms?lang=pt-BR')).text();
    expect(panel).toContain('data-admin-protected');
    for (const act of ['deactivate', 'delete']) {
      const r = await browser.request(`/account/platforms/cs2pro/${act}?lang=pt-BR`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
        body: 'confirm=yes',
      });
      expect(r.status).toBe(303);
      expect(location(r)).toContain('done=admin_protected');
    }
  });
});

describe('/subscribe pública', () => {
  it('cards Mensal e Anual lado a lado, Anual pré-selecionado, sem menu lateral, em 5 idiomas', async () => {
    for (const [lang, cta] of [
      ['pt-BR', 'Assinar agora'],
      ['pt-PT', 'Subscrever agora'],
      ['en', 'Subscribe now'],
      ['es', 'Suscribirme'],
      ['fr', 'Je m’abonne'],
    ] as const) {
      const res = await fetch(`${h.base}/subscribe?lang=${lang}`, {
        headers: BR,
        redirect: 'manual',
      });
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('data-subscribe-page');
      expect(html).toContain('data-interval="month"');
      expect(html).toContain('data-interval="year"');
      expect(html).toMatch(/id="bill-y"[^>]* checked>/);
      expect(html).toContain('value="price_gateM"');
      expect(html).toContain('value="price_gateY"');
      expect(html).toContain(cta);
      expect(html).toContain(`lang="${lang}"`);
      expect(html).not.toContain('class="sidebar');
      expect(html).toMatch(/economi|save|ahorra|poupe|−\d+/);
      // Dono, 25/12/2026: a comunidade saiu da página; no lugar, "Lobby GamePro" nos dois cards.
      expect(html.match(/<span>Lobby GamePro<\/span>/g)).toHaveLength(2);
      expect(html).not.toMatch(/comunidad|communit|communaut/i);
    }
  });

  it('no celular o Mensal nasce marcado e vem primeiro; no computador, o Anual segue marcado', async () => {
    const page = async (headers: Record<string, string>) =>
      (await fetch(`${h.base}/subscribe?lang=pt-BR`, { headers: { ...BR, ...headers } })).text();
    for (const headers of [
      {
        'user-agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1',
      },
      { 'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) Chrome/142.0 Mobile Safari/537.36' },
      { 'user-agent': 'Mozilla/5.0', 'sec-ch-ua-mobile': '?1' },
    ] as Record<string, string>[]) {
      const html = await page(headers);
      expect(html).toMatch(/id="bill-m"[^>]* checked>/);
      expect(html).not.toMatch(/id="bill-y"[^>]* checked>/);
      expect(html.indexOf('data-interval="month"')).toBeLessThan(
        html.indexOf('data-interval="year"'),
      );
    }
    const desktop = await page({
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0',
    });
    expect(desktop).toMatch(/id="bill-y"[^>]* checked>/);
    expect(desktop).not.toMatch(/id="bill-m"[^>]* checked>/);
  });

  it('seletor de idiomas igual ao da página inicial: bandeiras, mantém o endereço e troca o idioma', async () => {
    const pick = (html: string) =>
      /<details class="lang-select">.*?<\/details>/s.exec(html)?.[0].replace(/next=[^"]*/g, '');
    const home = await (await fetch(`${h.base}/?lang=pt-BR`)).text();
    const b = new Browser(h.base);
    const html = await (
      await b.request('/subscribe?lang=pt-BR&utm_source=x', { headers: BR })
    ).text();
    expect(pick(html)).toBeTruthy();
    expect(pick(html)).toBe(pick(home));
    expect(html).toContain('/assets/flags/fr.svg');
    const href = /href="(\/locale\/fr\?next=[^"]+)"/.exec(html)?.[1] ?? '';
    const next = location(await b.request(href));
    expect(next).toBe('/subscribe?utm_source=x');
    const fr = await (await b.request(next, { headers: BR })).text();
    expect(fr).toContain('<html lang="fr">');
    expect(fr).toContain(
      'Bonus de l’annuel : plan d’entraînement, configs, calls, anti-tilt et diagnostic de connexion<',
    );
  });

  it('entrar aparece no texto (computador) e embaixo dos planos (celular)', async () => {
    const html = await (await fetch(`${h.base}/subscribe?lang=pt-BR`, { headers: BR })).text();
    expect(html.match(/class="pp-login pp-(wide|narrow)"/g)).toHaveLength(2);
    expect(html.indexOf('pp-login pp-narrow')).toBeGreaterThan(
      html.indexOf('data-interval="year"'),
    );
    expect(html).toContain(
      'Bônus do anual: plano de treino, configs, calls, anti-tilt e diagnóstico de conexão<',
    );
  });
});
