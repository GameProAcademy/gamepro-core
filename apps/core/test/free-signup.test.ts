/**
 * Pedido do dono de 25/12/2026: "o lobby é grátis, ponha um botão de cadastro". No modo pago, o cadastro sem
 * compra abre só para quem vem do Lobby; os produtos pagos continuam fechados para essa conta.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freeSignupAllowed, paidAccessBlocked } from '../src/billing/access-gate.js';
import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { createClient } from '../src/identity/clients.js';
import {
  Browser,
  REDIRECT,
  authorizeUrl,
  location,
  pkcePair,
  seedPublicClient,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;

const setLobby = (status: string, access = true) =>
  h.db.query(
    `update billing_applications set launch_status = $1, default_access = $2 where app_key = 'lobby'`,
    [status, access],
  );

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid' });
  await seedPublicClient(h);
  await createClient(
    h.db,
    h.box,
    {
      clientId: 'gamepro-lobby-web',
      applicationKey: 'lobby',
      name: 'GamePro Lobby',
      type: 'public',
      redirectUris: [REDIRECT],
      postLogoutRedirectUris: ['http://localhost:5173/'],
    },
    { allowLoopback: true },
  );
  await h.db.query(
    `insert into gamepro_plan_entitlements (plan_id, app_key, entitlement_key)
     select id, 'cs2pro', 'all_access' from gamepro_plans where slug = 'passe' on conflict do nothing`,
  );
  await h.db.query(
    `update oauth_clients set events_uri = 'http://127.0.0.1:9/events' where client_id in ('cs2pro-web', 'gamepro-lobby-web')`,
  );
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  resetPaymentModeCache();
  await setLobby('enabled');
});

async function open(clientId: string) {
  const browser = new Browser(h.base);
  const res = await browser.request(
    authorizeUrl({ client_id: clientId, code_challenge: pkcePair().challenge }),
  );
  const loc = location(res);
  return { browser, loc, uid: new URL(loc, h.base).pathname.split('/')[2] ?? '' };
}

const signup = (email: string) => ({
  terms: 'on',
  displayName: 'Pessoa Lobby',
  gameNick: 'Lobby99',
  email,
  password: 'uma-senha-bem-longa-e-segura',
  locale: 'pt-BR',
});
const exists = async (email: string) =>
  (await h.db.query(`select 1 from user_emails where email_normalized = $1`, [email])).length;

describe('cadastro grátis pelo Lobby no modo pago', () => {
  it('a tela do Lobby oferece criar conta, sem mandar para os planos', async () => {
    const { browser, loc, uid } = await open('gamepro-lobby-web');
    const login = await (await browser.request(loc)).text();
    expect(login).not.toContain('data-subscribe-cta');
    expect(login).toContain(`/interaction/${uid}?mode=register`);
    const reg = await browser.request(`${loc}?mode=register`);
    expect(reg.status).toBe(200);
    expect(await reg.text()).toContain(`action="/interaction/${uid}/register"`);
  });

  it('cria a conta, avisa só o Lobby e segue o login; o produto pago continua barrado', async () => {
    const { browser, uid } = await open('gamepro-lobby-web');
    const res = await browser.post(`/interaction/${uid}/register`, signup('gratis@example.com'));
    expect(res.status).toBe(303);
    const [u] = await h.db.query<{ user_id: string }>(
      `select user_id from user_emails where email_normalized = 'gratis@example.com'`,
    );
    const id = u?.user_id ?? '';
    expect(id).not.toBe('');
    const events = await h.db.query<{ app_key: string }>(
      `select distinct c.application_key as app_key from product_events e
         join oauth_clients c on c.client_id = e.client_id
        where e.user_id = $1 and e.type = 'account.provision'`,
      [id],
    );
    expect(events.map((e) => e.app_key)).toEqual(['lobby']);
    expect(await paidAccessBlocked(h.db, id, 'cs2pro')).toBe(true);
    expect(await paidAccessBlocked(h.db, id, 'lobby')).toBe(false);
  });

  it('o login de um produto pago continua sem cadastro', async () => {
    const { browser, loc, uid } = await open('cs2pro-web');
    expect(await (await browser.request(loc)).text()).toContain('data-subscribe-cta');
    const res = await browser.post(`/interaction/${uid}/register`, signup('pago@example.com'));
    expect(res.status).toBe(403);
    expect(await exists('pago@example.com')).toBe(0);
  });

  it('fecha se o Lobby for reservado, desligado, sem acesso padrão ou passar a ser vendido', async () => {
    expect(await freeSignupAllowed(h.db, 'lobby')).toBe(true);
    for (const [status, access] of [
      ['reserved', true],
      ['disabled', true],
      ['enabled', false],
    ] as const) {
      await setLobby(status, access);
      expect(await freeSignupAllowed(h.db, 'lobby')).toBe(false);
    }
    await setLobby('enabled');
    await h.db.query(
      `insert into gamepro_plan_entitlements (plan_id, app_key, entitlement_key)
       select id, 'lobby', 'all_access' from gamepro_plans where slug = 'passe'`,
    );
    const { browser, uid } = await open('gamepro-lobby-web');
    const res = await browser.post(`/interaction/${uid}/register`, signup('vendido@example.com'));
    expect(res.status).toBe(403);
    await h.db.query(`delete from gamepro_plan_entitlements where app_key = 'lobby'`);
    expect(await freeSignupAllowed(h.db, 'cs2pro')).toBe(false);
    expect(await freeSignupAllowed(h.db, 'community')).toBe(false);
  });
});
