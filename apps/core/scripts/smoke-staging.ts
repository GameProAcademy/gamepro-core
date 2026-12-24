/**
 * Smoke test E2E do GamePro ID num ambiente publicado (staging).
 * Uso: STAGING_URL=https://... SMOKE_CLIENT_ID=staging-smoke tsx scripts/smoke-staging.ts
 * Requer um client público cadastrado com redirect http://localhost:5173/callback (nunca é chamado:
 * só lemos o Location). Cria uma conta descartável em @example.com.
 * O client `staging-smoke` não é de nenhum produto e o acesso é negado (ADR-0012). Usar SMOKE_CLIENT_ID=gamepro-account e
 * SMOKE_REDIRECT=<STAGING_URL>/account/callback.
 */
import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Browser, location, pkcePair, REDIRECT as HARNESS_REDIRECT } from '../test/harness.js';

// Em produção não existe client com redirect localhost: SMOKE_REDIRECT aponta para o https do client de teste.
const REDIRECT = process.env.SMOKE_REDIRECT ?? HARNESS_REDIRECT;

const base = process.env.STAGING_URL ?? '';
const clientId = process.env.SMOKE_CLIENT_ID ?? 'staging-smoke';
if (!base.startsWith('https://')) throw new Error('STAGING_URL https obrigatória');

const results: { check: string; ok: boolean; detail?: string }[] = [];
function check(name: string, ok: boolean, detail?: string) {
  results.push({ check: name, ok, detail });
}

function authorize(extra: Record<string, string>): string {
  return `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'openid email profile offline_access',
    redirect_uri: REDIRECT,
    state: randomBytes(8).toString('hex'),
    nonce: randomBytes(8).toString('hex'),
    code_challenge_method: 'S256',
    ...extra,
  })}`;
}

async function token(body: Record<string, string>) {
  const res = await fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...body }).toString(),
  });
  return { status: res.status, json: (await res.json()) as Record<string, string> };
}

const browser = new Browser(base);
const { verifier, challenge } = pkcePair();
const email = `smoke-${randomBytes(4).toString('hex')}@example.com`;

let loc = location(
  await browser.request(authorize({ code_challenge: challenge, ui_locales: 'pt-BR' })),
);
check(
  'authorize → interação',
  loc.includes('/interaction/'),
  loc.replace(/\/interaction\/[^/?]+/, '/interaction/<uid>'),
);
const uid = new URL(loc, base).pathname.split('/')[2] ?? '';
const page = await browser.request(`${loc}?mode=register`);
const html = await page.text();
check('tela de cadastro pt-BR', page.status === 200 && html.includes('Criar conta GamePro'));
check(
  'CSP sem inline',
  !(page.headers.get('content-security-policy') ?? '').includes('unsafe-inline'),
);

const reg = await browser.post(`/interaction/${uid}/register`, {
  displayName: 'Smoke Test',
  gameNick: 'SmokeTest',
  terms: 'on',
  email,
  password: randomBytes(18).toString('base64url'),
  locale: 'pt-BR',
});
check('cadastro → 303', reg.status === 303, String(reg.status));
loc = location(reg);
for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++) loc = location(await browser.request(loc));
const code = new URL(loc).searchParams.get('code') ?? '';
check('redirect com code', code.length > 10);

const t1 = await token({
  grant_type: 'authorization_code',
  code,
  redirect_uri: REDIRECT,
  code_verifier: verifier,
});
check('token 200', t1.status === 200, String(t1.status));
const jwks = createRemoteJWKSet(new URL(`${base}/oauth/jwks`));
// O issuer é o anunciado no discovery (em produção, o domínio definitivo; a URL testada pode ser a
// temporária do Railway). SMOKE_ISSUER fixa o valor esperado, para não aceitar qualquer coisa.
const expectedIssuer = process.env.SMOKE_ISSUER ?? base;
const { payload } = await jwtVerify(t1.json.id_token ?? '', jwks, {
  issuer: expectedIssuer,
  audience: clientId,
});
check('ID token válido (assinatura, iss, aud)', typeof payload.sub === 'string');

const ui = await fetch(`${base}/oauth/userinfo`, {
  headers: { authorization: `Bearer ${t1.json.access_token}` },
});
const claims = (await ui.json()) as Record<string, unknown>;
check('userinfo', ui.status === 200 && claims.email === email && claims.sub === payload.sub);

const r1 = await token({ grant_type: 'refresh_token', refresh_token: t1.json.refresh_token ?? '' });
check('refresh rotaciona', r1.status === 200 && r1.json.refresh_token !== t1.json.refresh_token);
const reuse = await token({
  grant_type: 'refresh_token',
  refresh_token: t1.json.refresh_token ?? '',
});
const family = await token({
  grant_type: 'refresh_token',
  refresh_token: r1.json.refresh_token ?? '',
});
check('reuso de refresh revoga a família', reuse.status === 400 && family.status === 400);

// Replay do code por último: RFC 6749 §4.1.2 — o servidor deve recusar e revogar os tokens já
// emitidos a partir dele. Verificamos as duas coisas com um token emitido pelo mesmo code.
const replay = await token({
  grant_type: 'authorization_code',
  code,
  redirect_uri: REDIRECT,
  code_verifier: verifier,
});
check('code de uso único', replay.status === 400 && replay.json.error === 'invalid_grant');
const afterReplay = await fetch(`${base}/oauth/userinfo`, {
  headers: { authorization: `Bearer ${t1.json.access_token}` },
});
check(
  'replay do code revoga tokens emitidos por ele',
  afterReplay.status === 401,
  String(afterReplay.status),
);

const noPkce = location(
  await new Browser(base).request(authorize({}).replace('&code_challenge_method=S256', '')),
);
check(
  'sem PKCE → invalid_request',
  new URL(noPkce).searchParams.get('error') === 'invalid_request',
);
const evil = await new Browser(base).request(
  authorize({ code_challenge: challenge, redirect_uri: 'https://evil.example/cb' }),
);
check(
  'redirect não registrada → 400 sem Location',
  evil.status === 400 && !evil.headers.get('location'),
);

const failed = results.filter((r) => !r.ok);
for (const r of results)
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? `  (${r.detail})` : ''}`);
console.log(
  `\n${results.length - failed.length}/${results.length} PASS — sub=${String(payload.sub)}`,
);
process.exit(failed.length ? 1 : 0);
