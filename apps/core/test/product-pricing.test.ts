/**
 * Grátis ou pago por produto (decisão do dono, 25/12/2026), com o Pagamento Global ligado:
 *  - Lobby grátis: quem chega por ele cria a conta e entra sem Passe;
 *  - Academy, Insights e o painel continuam mandando conta nova para os planos;
 *  - a conta grátis não entra em produto pago;
 *  - só o super admin troca, pelo Admin, e a plataforma afetada (só ela) é avisada.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paidAccessBlocked } from '../src/billing/access-gate.js';
import { getPaymentMode, setPaymentMode } from '../src/billing/payment-mode.js';
import { freeSignupAllowed, productPricing } from '../src/billing/product-pricing.js';
import { grantRole } from '../src/billing/rbac.js';
import { setProductRule } from '../src/identity/app-access.js';
import { createClient } from '../src/identity/clients.js';
import {
  Browser,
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
let boss: string;
const REDIRECT = 'http://localhost:5173/callback';

async function client(clientId: string, applicationKey: string, events: string | null = null) {
  await createClient(
    h.db,
    h.box,
    { clientId, applicationKey, name: clientId, type: 'public', redirectUris: [REDIRECT] },
    { allowLoopback: true },
  );
  await h.db.query('update oauth_clients set events_uri = $2 where client_id = $1', [
    clientId,
    events,
  ]);
}

const rule = (appKey: string, pricing: 'free' | 'paid') =>
  setProductRule(h.db, {
    appKey,
    launchStatus: 'enabled',
    defaultAccess: true,
    pricing,
    reason: 'teste',
    actorId: boss,
  });

async function open(clientId: string) {
  const browser = new Browser(h.base);
  const loc = location(
    await browser.request(
      authorizeUrl({ client_id: clientId, code_challenge: pkcePair().challenge }),
    ),
  );
  return { browser, loc, uid: new URL(loc, h.base).pathname.split('/')[2] ?? '' };
}

const signup = (email: string) => ({
  terms: 'on',
  displayName: 'Pessoa Teste',
  gameNick: 'Nick99',
  email,
  password: 'uma-senha-bem-longa-e-segura',
  locale: 'pt-BR',
});

/** Segue os redirecionamentos até sair do GamePro ID (code) ou parar numa página. */
async function follow(browser: Browser, first: Response): Promise<string> {
  let res = first;
  for (let i = 0; i < 8 && res.status === 303; i++) {
    const loc = location(res);
    if (loc.startsWith(REDIRECT)) return loc;
    res = await browser.request(loc);
  }
  return res.text();
}

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid', loginRateLimit: 1000 });
  await seedPublicClient(h); // cs2pro-web → cs2pro
  await client('lobby-web', 'lobby');
  await client('academy-web', 'academy', 'https://academy.example.com/events');
  boss = await seedUser(h, 'preco-boss@example.com');
  await grantRole(h.db, boss, 'super_admin', null);
  await rule('lobby', 'free');
});
afterAll(async () => {
  await h?.close();
});

describe('Grátis ou pago por produto', () => {
  it('migration: só o Lobby nasce grátis', async () => {
    const rows = await h.db.query<{ app_key: string; pricing: string }>(
      'select app_key, pricing from billing_applications order by app_key',
    );
    expect(rows.filter((r) => r.pricing === 'free').map((r) => r.app_key)).toEqual(['lobby']);
    expect(await getPaymentMode(h.db, { fresh: true })).toBe('paid');
  });

  it('pelo Lobby: a tela oferece criar conta, a conta nasce e entra sem Passe', async () => {
    const { browser, loc, uid } = await open('lobby-web');
    const login = await (await browser.request(loc)).text();
    expect(login).toContain('?mode=register');
    expect(login).not.toContain('data-subscribe-cta');
    const reg = await browser.request(`${loc}?mode=register`);
    expect(reg.status).toBe(200);
    expect(await reg.text()).toContain(`action="/interaction/${uid}/register"`);
    const end = await follow(
      browser,
      await browser.post(`/interaction/${uid}/register`, signup('veio-do-lobby@example.com')),
    );
    expect(new URL(end).searchParams.get('code')).toBeTruthy();
  });

  it('a conta grátis não entra na Academy nem no Insights', async () => {
    const [u] = await h.db.query<{ id: string }>(
      `select user_id as id from user_emails where email_normalized = 'veio-do-lobby@example.com'`,
    );
    const id = u?.id ?? '';
    expect(await paidAccessBlocked(h.db, id, 'lobby')).toBe(false);
    expect(await paidAccessBlocked(h.db, id, 'cs2pro')).toBe(true);
    expect(await paidAccessBlocked(h.db, id, 'academy')).toBe(true);
    for (const c of ['cs2pro-web', 'academy-web']) {
      const { browser, loc, uid } = await open(c);
      await browser.request(loc);
      const page = await follow(
        browser,
        await browser.post(`/interaction/${uid}/login`, {
          email: 'veio-do-lobby@example.com',
          password: 'uma-senha-bem-longa-e-segura',
        }),
      );
      expect(page, c).toContain('data-access-ended');
    }
  });

  it('pela Academy, pelo Insights e pelo painel, conta nova continua indo para os planos', async () => {
    await client('painel-web', 'gamepro-account');
    for (const [i, c] of ['cs2pro-web', 'academy-web', 'painel-web'].entries()) {
      const { browser, loc, uid } = await open(c);
      expect(await (await browser.request(loc)).text(), c).toContain('data-subscribe-cta');
      expect(location(await browser.request(`${loc}?mode=register`)), c).toContain('/subscribe');
      const email = `furou-${String(i)}@example.com`;
      const res = await browser.post(`/interaction/${uid}/register`, signup(email));
      expect(res.status, c).toBe(403);
      expect(
        await h.db.query('select 1 from user_emails where email_normalized = $1', [email]),
      ).toHaveLength(0);
    }
  });

  it('produto grátis reservado ou desligado não abre cadastro', async () => {
    for (const launchStatus of ['reserved', 'disabled'] as const) {
      await setProductRule(h.db, {
        appKey: 'lobby',
        launchStatus,
        defaultAccess: true,
        reason: 'teste',
        actorId: boss,
      });
      expect((await productPricing(h.db, 'lobby'))?.pricing).toBe('free');
      expect(await freeSignupAllowed(h.db, 'lobby')).toBe(false);
      const { browser, loc } = await open('lobby-web');
      expect(location(await browser.request(`${loc}?mode=register`))).toContain('/subscribe');
    }
    await rule('lobby', 'free');
  });

  it('Admin: super admin passa o Lobby para pago e volta; quem não tem Passe para de entrar', async () => {
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, {
      challenge: pkcePair().challenge,
      email: 'preco-boss@example.com',
    });
    const html = await (await b.request('/account/admin/products')).text();
    expect(html).toMatch(/id="pr-lobby"[^>]*><option value="free" selected>/);
    expect(html).toMatch(/id="pr-academy"[^>]*>.*?<option value="paid" selected>/);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
    const player = await seedUser(h, 'preco-player@example.com');
    const save = async (pricing: string) => {
      const res = await b.post('/account/admin/products/lobby', {
        _csrf: csrf,
        status: 'enabled',
        default: 'yes',
        pricing,
        reason: 'mudança de preço',
      });
      expect(location(res)).toContain('ok=');
    };
    await save('paid');
    expect(await paidAccessBlocked(h.db, player, 'lobby')).toBe(true);
    // Fora de qualquer plano, vale qualquer Passe vigente.
    await h.db.query(
      `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, starts_at)
       values ($1, 'cs2pro', 'all_access', 'manual', 'preco', 'active', now() - interval '1 day')`,
      [player],
    );
    expect(await paidAccessBlocked(h.db, player, 'lobby')).toBe(false);
    const { browser, loc } = await open('lobby-web');
    expect(location(await browser.request(`${loc}?mode=register`))).toContain('/subscribe');
    await save('free');
    const [last] = await h.db.query<{ previous: unknown; next: unknown }>(
      `select previous, next from application_settings_history where app_key = 'lobby' order by id desc limit 1`,
    );
    expect(last).toMatchObject({ previous: { pricing: 'paid' }, next: { pricing: 'free' } });
  });

  it('a plataforma que mudou recebe o próprio modo, e só ela; ligar o global respeita a exceção', async () => {
    const events = () =>
      h.db.query<{ app_key: string; mode: string }>(
        `select app_key, data->>'payment_mode' as mode from product_events
          where type = 'commercial.mode' order by id`,
      );
    await rule('academy', 'free');
    expect((await events()).at(-1)).toEqual({ app_key: 'academy', mode: 'free' });
    const n = (await events()).length;
    await rule('lobby', 'paid'); // sem endereço de avisos: nada a enviar
    await rule('lobby', 'free');
    expect(await events()).toHaveLength(n);
    await setPaymentMode(h.db, { mode: 'free', actor: boss, reason: 'desligar no teste' });
    await setPaymentMode(h.db, { mode: 'paid', actor: boss, reason: 'ligar de novo no teste' });
    expect((await events()).at(-1)).toEqual({ app_key: 'academy', mode: 'free' });
    await rule('academy', 'paid');
    expect((await events()).at(-1)).toEqual({ app_key: 'academy', mode: 'paid' });
  });
});
