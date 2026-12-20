/** Cadastro e login: mostrar senha, requisitos, Termos, Nome completo + Nick no jogo, logo FACEIT. */
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FaceitClient } from '../src/identity/faceit.js';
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
  tokenRequest,
  type Harness,
} from './harness.js';

let h: Harness;
const fake: FaceitClient = {
  authorizeUrl: (state) => `https://faceit.test/authorize?state=${encodeURIComponent(state)}`,
  exchange: async (code) => code,
  profile: async () => ({ id: 'x', nickname: 'x', email: null, emailVerified: false }),
};

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, faceitClient: fake });
  await seedPublicClient(h);
});
afterAll(async () => h?.close());

async function openLogin(b: Browser, challenge = pkcePair().challenge): Promise<string> {
  const res = await b.request(
    authorizeUrl({ client_id: 'cs2pro-web', code_challenge: challenge, state: 'x' }),
  );
  const loc = location(res);
  expect((await b.request(loc)).status).toBe(200);
  return new URL(loc, h.base).pathname.split('/')[2] ?? '';
}

describe('telas de entrar e criar conta', () => {
  it('entrar: senha com botão de mostrar; FACEIT com o logo', async () => {
    const b = new Browser(h.base);
    await b.request('/locale/pt-BR?next=%2F');
    const uid = await openLogin(b);
    const html = await (await b.request(`/interaction/${uid}`)).text();
    expect(html).toContain('data-reveal="password"');
    expect(html).toContain('aria-label="Mostrar senha"');
    expect(html).toMatch(/data-faceit-login>\s*<svg[^>]*data-brand="faceit"/);
  });

  it('criar conta: Nome completo, Nick no jogo, requisitos sem "12 caracteres", Termos com dois links', async () => {
    const b = new Browser(h.base);
    await b.request('/locale/pt-BR?next=%2F');
    const uid = await openLogin(b);
    const html = await (await b.request(`/interaction/${uid}?mode=register`)).text();
    expect(html).toContain('>Nome completo<');
    expect(html).toContain('name="gameNick"');
    expect(html).toContain('>Nick no jogo<');
    expect(html).not.toContain('Nome de exibição');
    expect(html).not.toContain('data-rule="long"');
    expect(html).toContain('data-rules hidden');
    expect(html).toContain('data-reveal="passwordConfirm"');
    expect(html).toContain(
      'Concordo com os <a href="https://gamepro.network/terms" target="_blank" rel="noopener">Termos de Uso</a> e <a href="https://gamepro.network/privacy" target="_blank" rel="noopener">Privacidade</a>',
    );
    await b.request('/locale/en?next=%2F');
    const en = await (await b.request(`/interaction/${uid}?mode=register`)).text();
    expect(en).toContain('I agree to the <a href="https://gamepro.network/terms"');
    expect(en).toContain('>Terms of Use</a> and <a href="https://gamepro.network/privacy"');
  });

  it('nick é obrigatório no cadastro e vai no ID token (nickname) junto com o nome completo', async () => {
    const b = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const uid = await openLogin(b, challenge);
    const base = {
      terms: 'on',
      displayName: 'Ana Maria Souza',
      email: 'nick@example.com',
      password: PASSWORD,
      passwordConfirm: PASSWORD,
      locale: 'pt-BR',
    };
    expect((await b.post(`/interaction/${uid}/register`, base)).status).toBe(422);
    expect((await b.post(`/interaction/${uid}/register`, { ...base, gameNick: 'a' })).status).toBe(
      422,
    );
    const ok = await b.post(`/interaction/${uid}/register`, { ...base, gameNick: 'AnaFrag' });
    expect(ok.status).toBe(303);
    let loc = location(ok);
    for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
    const code = new URL(loc).searchParams.get('code') ?? '';
    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    });
    const claims = decodeJwt(((await res.json()) as { id_token: string }).id_token);
    expect(claims.name).toBe('Ana Maria Souza');
    expect(claims.nickname).toBe('AnaFrag');
  });

  it('painel: troca nome completo e nick (contas antigas podem preencher o nick)', async () => {
    await seedUser(h, 'old@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'old@example.com' });
    const page = await (await b.request('/account?lang=pt-BR')).text();
    expect(page).toContain('data-profile-names');
    const post = (body: string) =>
      b.request('/account/profile/names?lang=pt-BR', {
        method: 'POST',
        headers: { origin: h.base, 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });
    expect((await post('displayName=Novo+Nome&gameNick=x')).status).toBe(422);
    expect((await post('displayName=Novo+Nome&gameNick=NovoNick')).status).toBe(200);
    const [p] = await h.db.query<{ display_name: string; game_nick: string }>(
      `select display_name, game_nick from user_profiles p join user_emails e on e.user_id = p.user_id
        where e.email_normalized = 'old@example.com'`,
    );
    expect(p).toEqual({ display_name: 'Novo Nome', game_nick: 'NovoNick' });
    const forged = await b.request('/account/profile/names', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'displayName=X&gameNick=Hacked',
    });
    expect(forged.status).toBe(403);
  });
});
