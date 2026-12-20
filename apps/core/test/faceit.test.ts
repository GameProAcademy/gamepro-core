/** Entrar com FACEIT no GamePro ID: ligação por id FACEIT provado, nunca por e-mail. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FaceitClient } from '../src/identity/faceit.js';
import { resolveFaceitId } from '../src/identity/faceit.js';
import {
  Browser,
  PASSWORD,
  REDIRECT,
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
let playerId = '';
const FACEIT_A = '11111111-2222-4333-8444-555555555555';
const FACEIT_B = '66666666-7777-4888-9999-aaaaaaaaaaaa';

/** FACEIT falso: o "code" é o id da conta FACEIT que a pessoa provou. */
const fake: FaceitClient = {
  authorizeUrl: (state, challenge) =>
    `https://faceit.test/authorize?state=${encodeURIComponent(state)}&cc=${encodeURIComponent(challenge)}`,
  exchange: async (code) => {
    if (code === 'bad') throw new Error('invalid_grant');
    return `token-${code}`;
  },
  profile: async (token) => ({ id: token.replace('token-', ''), nickname: 'Nick' }),
};

async function openLogin(b: Browser): Promise<string> {
  const res = await b.request(
    authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge, state: 'x' }),
  );
  const loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  expect((await b.request(loc)).status).toBe(200);
  return uid;
}

/** /interaction/:uid/faceit → FACEIT (falso) → /auth/faceit/callback → /complete. */
async function faceitRoundTrip(b: Browser, uid: string, faceitId: string): Promise<Response> {
  const start = await b.request(`/interaction/${uid}/faceit`);
  expect(start.status).toBe(303);
  const state = new URL(location(start)).searchParams.get('state') ?? '';
  const cb = await b.request(
    `/auth/faceit/callback?code=${faceitId}&state=${encodeURIComponent(state)}`,
  );
  expect(cb.status).toBe(303);
  return b.request(location(cb));
}

async function follow(b: Browser, res: Response): Promise<string> {
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) {
    res = await b.request(loc);
    loc = location(res);
  }
  return loc;
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, faceitClient: fake });
  await seedPublicClient(h);
  playerId = await seedUser(h, 'player@example.com');
});
afterAll(async () => {
  await h?.close();
});

describe('Entrar com FACEIT', () => {
  it('lê o id da conta FACEIT do userinfo (guid primeiro; sub só se for UUID)', () => {
    expect(resolveFaceitId({ guid: FACEIT_A, sub: 'x' })).toBe(FACEIT_A);
    expect(resolveFaceitId({ sub: 'not-a-uuid-value' })).toBeNull();
    expect(resolveFaceitId({ sub: FACEIT_B })).toBe(FACEIT_B);
  });

  it('a tela de entrada mostra "Entrar com FACEIT"', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const html = await (await b.request(`/interaction/${uid}`)).text();
    expect(html).toContain(`href="/interaction/${uid}/faceit"`);
  });

  it('conta FACEIT ainda não ligada: pede para entrar e liga só depois do login, na mesma interação', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const done = await faceitRoundTrip(b, uid, FACEIT_A);
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('not linked to a GamePro ID yet');
    // Nada ligado ainda (nunca por e-mail).
    const none = await h.db.query(`select 1 from user_external_identities where subject = $1`, [
      FACEIT_A,
    ]);
    expect(none).toHaveLength(0);
    const login = await b.post(`/interaction/${uid}/login`, {
      email: 'player@example.com',
      password: PASSWORD,
    });
    expect(login.status).toBe(303);
    const [row] = await h.db.query<{ user_id: string; nickname: string }>(
      `select user_id, nickname from user_external_identities where provider = 'faceit' and subject = $1`,
      [FACEIT_A],
    );
    expect(row?.user_id).toBe(playerId);
  });

  it('conta FACEIT ligada: entra direto, sem senha', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const done = await faceitRoundTrip(b, uid, FACEIT_A);
    expect(done.status).toBe(303);
    const loc = await follow(b, done);
    expect(new URL(loc).searchParams.get('code')).toBeTruthy();
    const [a] = await h.db.query<{ outcome: string }>(
      `select outcome from audit_logs where action = 'auth.login' and metadata->>'method' = 'faceit'
        and actor_user_id = $1 order by id desc limit 1`,
      [playerId],
    );
    expect(a?.outcome).toBe('success');
  });

  it('state é de uso único; tíquete não serve em outra interação; erro da FACEIT não entra', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const start = await b.request(`/interaction/${uid}/faceit`);
    const state = new URL(location(start)).searchParams.get('state') ?? '';
    const cb = await b.request(
      `/auth/faceit/callback?code=${FACEIT_A}&state=${encodeURIComponent(state)}`,
    );
    const ticketUrl = location(cb);
    const replay = await b.request(
      `/auth/faceit/callback?code=${FACEIT_A}&state=${encodeURIComponent(state)}`,
    );
    expect(location(replay)).toBe('/account/login');
    const other = new Browser(h.base);
    const uid2 = await openLogin(other);
    const t = new URL(ticketUrl, h.base).searchParams.get('t') ?? '';
    const stolen = await other.request(
      `/interaction/${uid2}/faceit/complete?t=${encodeURIComponent(t)}`,
    );
    expect(stolen.status).toBe(400);
    const uid3 = await openLogin(b);
    const s3 =
      new URL(location(await b.request(`/interaction/${uid3}/faceit`))).searchParams.get('state') ??
      '';
    const bad = await b.request(`/auth/faceit/callback?code=bad&state=${encodeURIComponent(s3)}`);
    expect(location(bad)).toBe(`/interaction/${uid3}`);
  });

  it('página Segurança: liga e desliga com a sessão; conta FACEIT de outra pessoa é recusada', async () => {
    const other = await seedUser(h, 'other@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'other@example.com' });
    const sec = await (await b.request('/account/security?lang=en')).text();
    expect(sec).toContain('data-faceit-link');
    // Conta FACEIT já ligada ao player: recusada.
    let start = await b.request('/account/faceit/link');
    let state = new URL(location(start)).searchParams.get('state') ?? '';
    let cb = await b.request(
      `/auth/faceit/callback?code=${FACEIT_A}&state=${encodeURIComponent(state)}`,
    );
    expect(location(cb)).toBe('/account/security?faceit=taken');
    // Conta FACEIT livre: ligada à própria conta.
    start = await b.request('/account/faceit/link');
    state = new URL(location(start)).searchParams.get('state') ?? '';
    cb = await b.request(
      `/auth/faceit/callback?code=${FACEIT_B}&state=${encodeURIComponent(state)}`,
    );
    expect(location(cb)).toBe('/account/security?faceit=linked');
    const [row] = await h.db.query<{ user_id: string }>(
      `select user_id from user_external_identities where subject = $1`,
      [FACEIT_B],
    );
    expect(row?.user_id).toBe(other);
    const un = await b.request('/account/faceit/unlink', {
      method: 'POST',
      headers: { origin: h.base, 'content-type': 'application/x-www-form-urlencoded' },
      body: '',
    });
    expect(location(un)).toBe('/account/security?faceit=unlinked');
    const gone = await h.db.query(`select 1 from user_external_identities where subject = $1`, [
      FACEIT_B,
    ]);
    expect(gone).toHaveLength(0);
  });
});
