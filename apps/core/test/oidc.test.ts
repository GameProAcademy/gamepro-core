import { createRemoteJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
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

interface TokenSet {
  access_token: string;
  id_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

let h: Harness;
let userId: string;

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  await seedPublicClient(h, 'academy-web');
  userId = await seedUser(h);
});
afterAll(async () => {
  await h?.close();
});

describe('discovery e JWKS', () => {
  it('publica metadados OIDC coerentes com o issuer e exige S256', async () => {
    const res = await fetch(`${h.base}/.well-known/openid-configuration`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as Record<string, unknown>;
    expect(meta.issuer).toBe(h.base);
    expect(meta.authorization_endpoint).toBe(`${h.base}/oauth/authorize`);
    expect(meta.token_endpoint).toBe(`${h.base}/oauth/token`);
    expect(meta.jwks_uri).toBe(`${h.base}/oauth/jwks`);
    expect(meta.revocation_endpoint).toBe(`${h.base}/oauth/revoke`);
    expect(meta.end_session_endpoint).toBe(`${h.base}/oauth/logout`);
    expect(meta.code_challenge_methods_supported).toEqual(['S256']);
    expect(meta.response_types_supported).toEqual(['code']);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('expõe apenas chaves públicas no JWKS', async () => {
    const jwks = (await (await fetch(`${h.base}/oauth/jwks`)).json()) as {
      keys: Record<string, unknown>[];
    };
    expect(jwks.keys.length).toBeGreaterThan(0);
    for (const k of jwks.keys) {
      for (const priv of ['d', 'p', 'q', 'dp', 'dq', 'qi']) expect(k).not.toHaveProperty(priv);
    }
  });
});

describe('Authorization Code + PKCE', () => {
  it('fluxo completo: login, code, tokens, ID token válido, userinfo', async () => {
    const { verifier, challenge } = pkcePair();
    const browser = new Browser(h.base);
    const { code, state } = await loginAndGetCode(h, browser, { challenge, state: 'abc123' });
    expect(state).toBe('abc123');

    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    });
    expect(res.status).toBe(200);
    const tokens = (await res.json()) as TokenSet;
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.expires_in).toBeLessThanOrEqual(600);
    expect(tokens.refresh_token).toBeTruthy();

    const jwks = createRemoteJWKSet(new URL(`${h.base}/oauth/jwks`));
    const { payload } = await jwtVerify(tokens.id_token, jwks, {
      issuer: h.base,
      audience: 'cs2pro-web',
    });
    expect(payload.sub).toBe(userId);
    expect(payload.nonce).toBeTruthy();
    // Supabase (Custom OIDC Provider) lê o e-mail do ID token.
    expect(payload.email).toBe('player@example.com');
    expect(typeof payload.email_verified).toBe('boolean');

    const ui = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(ui.status).toBe(200);
    const claims = (await ui.json()) as Record<string, unknown>;
    expect(claims).toMatchObject({
      sub: userId,
      email: 'player@example.com',
      email_verified: false,
      name: 'Player One',
      locale: 'pt-BR',
    });
  });

  it('segundo app reaproveita a sessão (SSO) sem pedir senha de novo', async () => {
    const browser = new Browser(h.base);
    await loginAndGetCode(h, browser, { challenge: pkcePair().challenge });
    const res = await browser.request(
      authorizeUrl({ client_id: 'academy-web', code_challenge: pkcePair().challenge }),
    );
    let loc = location(res);
    for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++) {
      expect(loc).not.toMatch(/login/);
      const r = await browser.request(loc);
      if (r.status === 200) throw new Error('pediu interação de login');
      loc = location(r);
    }
    expect(new URL(loc).searchParams.get('code')).toBeTruthy();
  });

  it('rejeita pedido sem code_challenge (PKCE obrigatório)', async () => {
    const url = authorizeUrl({ client_id: 'cs2pro-web' }).replace(
      '&code_challenge_method=S256',
      '',
    );
    const res = await new Browser(h.base).request(url);
    const loc = location(res);
    expect(loc.startsWith(REDIRECT)).toBe(true);
    expect(new URL(loc).searchParams.get('error')).toBe('invalid_request');
  });

  it('rejeita método plain de PKCE', async () => {
    const res = await new Browser(h.base).request(
      authorizeUrl({
        client_id: 'cs2pro-web',
        code_challenge: 'x'.repeat(43),
        code_challenge_method: 'plain',
      }),
    );
    expect(new URL(location(res)).searchParams.get('error')).toBe('invalid_request');
  });

  it('não redireciona para redirect_uri não registrada (open redirect)', async () => {
    const res = await new Browser(h.base).request(
      authorizeUrl({
        client_id: 'cs2pro-web',
        code_challenge: pkcePair().challenge,
        redirect_uri: 'https://evil.example/callback',
      }),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('rejeita code_verifier errado', async () => {
    const { challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: pkcePair().verifier,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('authorization code é de uso único (replay)', async () => {
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const body = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    };
    expect((await tokenRequest(h, body)).status).toBe(200);
    const replay = await tokenRequest(h, body);
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('replay do code revoga os tokens já emitidos a partir dele (RFC 6749 §4.1.2)', async () => {
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const body = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    };
    const first = (await (await tokenRequest(h, body)).json()) as TokenSet;
    const ok = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${first.access_token}` },
    });
    expect(ok.status).toBe(200);
    expect((await tokenRequest(h, body)).status).toBe(400);
    const revoked = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${first.access_token}` },
    });
    expect(revoked.status).toBe(401);
  });

  it('code emitido para um client não serve para outro (token substitution)', async () => {
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'academy-web',
      code_verifier: verifier,
    });
    expect(res.status).toBe(400);
  });
});

describe('armazenamento de tokens', () => {
  it('o banco não contém nenhum token bearer utilizável (só hashes)', async () => {
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const tokens = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as TokenSet;
    const dump = JSON.stringify(await h.db.query('select model, id, payload from oidc_payloads'));
    for (const secret of [code, tokens.access_token, tokens.refresh_token]) {
      expect(dump).not.toContain(secret);
    }
    const models = await h.db.query<{ model: string; id: string }>(
      `select model, id from oidc_payloads where model in ('AccessToken','RefreshToken','AuthorizationCode')`,
    );
    expect(models.length).toBeGreaterThanOrEqual(3);
    for (const m of models) expect(m.id.startsWith('sha256:')).toBe(true);
    // e os tokens continuam funcionando
    const ui = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(ui.status).toBe(200);
  });
});

describe('refresh token e revogação', () => {
  async function freshTokens(): Promise<TokenSet> {
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), { challenge });
    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    });
    return (await res.json()) as TokenSet;
  }

  it('rotaciona o refresh token e detecta reutilização revogando o grant', async () => {
    const t1 = await freshTokens();
    const r1 = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: t1.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(r1.status).toBe(200);
    const t2 = (await r1.json()) as TokenSet;
    expect(t2.refresh_token).not.toBe(t1.refresh_token);

    // Reuso do token antigo (cenário de roubo) → invalid_grant e família inteira revogada.
    const reuse = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: t1.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(reuse.status).toBe(400);
    const after = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: t2.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(after.status).toBe(400);
  });

  it('revogação do access token tem efeito imediato', async () => {
    const t = await freshTokens();
    const rev = await fetch(`${h.base}/oauth/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.access_token, client_id: 'cs2pro-web' }).toString(),
    });
    expect(rev.status).toBe(200);
    const ui = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${t.access_token}` },
    });
    expect(ui.status).toBe(401);
  });

  it('um client não consegue revogar token de outro client', async () => {
    const t = await freshTokens();
    await fetch(`${h.base}/oauth/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.access_token, client_id: 'academy-web' }).toString(),
    });
    const ui = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${t.access_token}` },
    });
    expect(ui.status).toBe(200);
  });

  it('client público não pode usar introspecção', async () => {
    const t = await freshTokens();
    const res = await fetch(`${h.base}/oauth/introspect`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.access_token, client_id: 'cs2pro-web' }).toString(),
    });
    const body = (await res.json()) as { active?: boolean; error?: string };
    expect(body.active === true).toBe(false);
  });

  it('conta suspensa deixa de obter userinfo', async () => {
    const t = await freshTokens();
    await h.db.query(`update users set status = 'suspended' where id = $1`, [userId]);
    try {
      const ui = await fetch(`${h.base}/oauth/userinfo`, {
        headers: { authorization: `Bearer ${t.access_token}` },
      });
      expect(ui.status).toBe(401);
    } finally {
      await h.db.query(`update users set status = 'active' where id = $1`, [userId]);
    }
  });
});
