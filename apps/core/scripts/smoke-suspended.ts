/**
 * Conta suspensa e client desativado: tokens e sessões que JÁ existiam param de funcionar.
 * Fase 1 cria a conta C (tokens + sessão) e espera o operador suspender C e desativar o client
 * (arquivo /tmp/stg-susp/go); fase 2 tenta usar tudo de novo.
 *
 *   STAGING_URL=https://... SMOKE_CLIENT_ID=... SMOKE_REDIRECT=https://... tsx scripts/smoke-suspended.ts
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { Browser, location, pkcePair } from '../test/harness.js';

const base = process.env.STAGING_URL ?? '';
const clientId = process.env.SMOKE_CLIENT_ID ?? '';
const REDIRECT = process.env.SMOKE_REDIRECT ?? '';
const DIR = '/tmp/stg-susp';
mkdirSync(DIR, { recursive: true, mode: 0o700 });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, d?: string) => {
  results.push([n, ok, d]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`);
};
async function token(body: Record<string, string>) {
  const r = await fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...body }).toString(),
  });
  return { status: r.status, json: (await r.json()) as Record<string, string> };
}
function authorize(challenge: string) {
  return `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'openid email offline_access',
    redirect_uri: REDIRECT,
    state: 's',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
  })}`;
}

const b = new Browser(base);
const email = `susp-c-${randomBytes(4).toString('hex')}@example.com`;
const password = randomBytes(18).toString('base64url');
const pk = pkcePair();
let loc = location(await b.request(authorize(pk.challenge)));
const uid = new URL(loc, base).pathname.split('/')[2] ?? '';
await b.request(`${loc}?mode=register`);
const reg = await b.post(`/interaction/${uid}/register`, {
  displayName: 'Susp C',
  email,
  password,
  locale: 'pt-BR',
});
loc = location(reg);
for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
const t = await token({
  grant_type: 'authorization_code',
  code: new URL(loc).searchParams.get('code') ?? '',
  redirect_uri: REDIRECT,
  code_verifier: pk.verifier,
});
const sub = String(decodeJwt(t.json.id_token ?? '').sub);
const ui0 = await fetch(`${base}/oauth/userinfo`, {
  headers: { authorization: `Bearer ${t.json.access_token}` },
});
check(
  'antes: conta C ativa com tokens e painel',
  ui0.status === 200 && (await b.request('/account')).status === 200,
);
console.log(`WAIT ${sub} ${email}`);
for (let i = 0; i < 600 && !existsSync(`${DIR}/go`); i++)
  await new Promise((r) => setTimeout(r, 1000));
rmSync(`${DIR}/go`, { force: true });

const ui1 = await fetch(`${base}/oauth/userinfo`, {
  headers: { authorization: `Bearer ${t.json.access_token}` },
});
check('access token emitido antes não lê mais dados', ui1.status !== 200, String(ui1.status));
const rf = await token({ grant_type: 'refresh_token', refresh_token: t.json.refresh_token ?? '' });
check('refresh token emitido antes não gera tokens', rf.status !== 200, String(rf.status));
const panel = await b.request('/account');
check('sessão SSO de C não abre o painel', panel.status !== 200, String(panel.status));
const pk2 = pkcePair();
const r2 = await b.request(authorize(pk2.challenge));
check('client desativado não inicia autorização', r2.status === 400, String(r2.status));
const fresh = new Browser(base);
const other = await fresh.request(
  `/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: 'gamepro-account', scope: 'openid', redirect_uri: 'https://hub.gamepro.gg/account/callback', state: 's', code_challenge: pk2.challenge, code_challenge_method: 'S256' })}`,
);
const loc2 = location(other);
const uid2 = new URL(loc2, base).pathname.split('/')[2] ?? '';
await fresh.request(loc2);
const login = await fresh.post(`/interaction/${uid2}/login`, { email, password });
check(
  'senha correta de conta suspensa não autentica (outro client ativo)',
  login.status !== 303,
  String(login.status),
);
const failed = results.filter((r) => !r[1]).length;
console.log(`RESULT ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
