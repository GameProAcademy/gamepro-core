import { createGameProId, GameProIdError } from '@gamepro/id-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  PASSWORD,
  REDIRECT,
  location,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
let userId: string;

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  userId = await seedUser(h, 'sdk@example.com');
});
afterAll(async () => {
  await h?.close();
});

/** Simula o usuário no navegador: abre a URL do SDK, faz login e devolve a URL de callback. */
async function userLogsIn(url: string): Promise<string> {
  const browser = new Browser(h.base);
  let loc = location(await browser.request(url));
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await browser.request(loc);
  loc = location(
    await browser.post(`/interaction/${uid}/login`, {
      email: 'sdk@example.com',
      password: PASSWORD,
    }),
  );
  for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++)
    loc = location(await browser.request(loc));
  return loc;
}

describe('@gamepro/id-sdk contra o GamePro ID real', () => {
  const sdk = () =>
    createGameProId({ issuer: h.base, clientId: 'cs2pro-web', redirectUri: REDIRECT });

  it('login, callback, userinfo, refresh, logout e revogação', async () => {
    const client = sdk();
    const login = await client.startLogin({ uiLocales: 'en' });
    expect(login.url).toContain('code_challenge_method=S256');
    expect(login.url).not.toContain(login.codeVerifier);

    const callback = await userLogsIn(login.url);
    const { tokens, claims } = await client.handleCallback(callback, login);
    expect(claims.sub).toBe(userId);
    expect((await client.userinfo(tokens.access_token)).email).toBe('sdk@example.com');

    const refreshed = await client.refresh(tokens.refresh_token ?? '');
    expect(refreshed.access_token).not.toBe(tokens.access_token);

    const logout = await client.logoutUrl({ idTokenHint: tokens.id_token ?? '' });
    expect(logout.startsWith(`${h.base}/oauth/logout?`)).toBe(true);

    await client.revoke(refreshed.access_token);
    await expect(client.userinfo(refreshed.access_token)).rejects.toBeInstanceOf(GameProIdError);
  });

  it('recusa callback com state diferente (CSRF no callback)', async () => {
    const client = sdk();
    const login = await client.startLogin();
    const callback = await userLogsIn(login.url);
    await expect(
      client.handleCallback(callback, { ...login, state: 'forged' }),
    ).rejects.toMatchObject({ code: 'state_mismatch' });
  });

  it('recusa ID token com nonce diferente (replay)', async () => {
    const client = sdk();
    const login = await client.startLogin();
    const callback = await userLogsIn(login.url);
    await expect(
      client.handleCallback(callback, { ...login, nonce: 'other' }),
    ).rejects.toMatchObject({ code: 'invalid_id_token' });
  });

  it('recusa issuer divergente na descoberta', async () => {
    const client = createGameProId({
      issuer: `${h.base}/`,
      clientId: 'cs2pro-web',
      redirectUri: REDIRECT,
    });
    await expect(client.discover()).rejects.toBeInstanceOf(GameProIdError);
  });
});
