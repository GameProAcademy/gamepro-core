/**
 * E2E dos fluxos de conta no staging, em etapas (o link do e-mail é lido do outbox pelo operador, já que
 * MAIL_TRANSPORT=outbox não envia nada). Estado local em /tmp (nunca commitado).
 *   stage=register  → cria conta e sessão ativa, guarda tokens
 *   stage=verify    VERIFY_TOKEN=...  → confirma e-mail (e testa replay)
 *   stage=forgot    → pede recuperação (e compara com e-mail inexistente)
 *   stage=reset     RESET_TOKEN=...   → senha fraca (422), troca, revogação de sessões, replay
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Browser, REDIRECT, location, pkcePair } from '../test/harness.js';

const base = process.env.STAGING_URL ?? '';
const stage = process.env.STAGE ?? '';
const STATE = '/tmp/stg-account-state.json';
const clientId = 'staging-smoke';
interface State {
  email: string;
  access: string;
  refresh: string;
}
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, d?: string) => results.push([n, ok, d]);

async function token(body: Record<string, string>) {
  const r = await fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...body }).toString(),
  });
  return { status: r.status, json: (await r.json()) as Record<string, string> };
}

if (stage === 'register') {
  const email = `acct-${randomBytes(4).toString('hex')}@example.com`;
  const b = new Browser(base);
  const { verifier, challenge } = pkcePair();
  let loc = location(
    await b.request(
      `/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, scope: 'openid email profile offline_access', redirect_uri: REDIRECT, state: 's1', nonce: 'n1', code_challenge: challenge, code_challenge_method: 'S256', ui_locales: 'es' })}`,
    ),
  );
  const uid = new URL(loc, base).pathname.split('/')[2] ?? '';
  await b.request(`${loc}?mode=register`);
  const reg = await b.post(`/interaction/${uid}/register`, {
    displayName: 'Acct Smoke',
    email,
    password: randomBytes(18).toString('base64url'),
    locale: 'es',
  });
  check('cadastro', reg.status === 303);
  loc = location(reg);
  for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
  const t = await token({
    grant_type: 'authorization_code',
    code: new URL(loc).searchParams.get('code') ?? '',
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  });
  check('tokens emitidos', t.status === 200);
  const ui = await fetch(`${base}/oauth/userinfo`, {
    headers: { authorization: `Bearer ${t.json.access_token}` },
  });
  const claims = (await ui.json()) as { email_verified?: boolean };
  check('email_verified=false antes da verificação', claims.email_verified === false);
  writeFileSync(
    STATE,
    JSON.stringify({
      email,
      access: t.json.access_token ?? '',
      refresh: t.json.refresh_token ?? '',
    } satisfies State),
    { mode: 0o600 },
  );
  console.log(`EMAIL ${email}`);
} else {
  const st = JSON.parse(readFileSync(STATE, 'utf8')) as State;
  if (stage === 'verify') {
    const tk = process.env.VERIFY_TOKEN ?? '';
    const page = await fetch(`${base}/account/verify-email?token=${tk}&lang=es`);
    check(
      'GET mostra botão (200) sem consumir',
      page.status === 200 && (await page.text()).includes('Confirmar correo'),
    );
    const ok = await new Browser(base).post('/account/verify-email?lang=es', { token: tk });
    check('POST confirma (200)', ok.status === 200);
    const replay = await new Browser(base).post('/account/verify-email', { token: tk });
    check('replay do link → 400', replay.status === 400);
  } else if (stage === 'forgot') {
    const a = await (
      await new Browser(base).post('/account/password/forgot?lang=en', { email: st.email })
    ).text();
    const b2 = await (
      await new Browser(base).post('/account/password/forgot?lang=en', {
        email: `nobody-${randomBytes(4).toString('hex')}@example.com`,
      })
    ).text();
    check('resposta idêntica com e sem conta', a === b2);
  } else if (stage === 'reset') {
    const tk = process.env.RESET_TOKEN ?? '';
    const weak = await new Browser(base).post('/account/password/reset', {
      token: tk,
      password: 'curta',
    });
    check('senha fraca → 422 sem consumir', weak.status === 422);
    const before = await fetch(`${base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${st.access}` },
    });
    check('sessão ativa antes da troca', before.status === 200);
    const done = await new Browser(base).post('/account/password/reset', {
      token: tk,
      password: randomBytes(18).toString('base64url'),
    });
    check('troca de senha → 200', done.status === 200);
    const ui = await fetch(`${base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${st.access}` },
    });
    check('access token revogado após troca', ui.status === 401, String(ui.status));
    const rf = await token({ grant_type: 'refresh_token', refresh_token: st.refresh });
    check('refresh token revogado após troca', rf.status === 400, String(rf.status));
    const replay = await new Browser(base).post('/account/password/reset', {
      token: tk,
      password: randomBytes(18).toString('base64url'),
    });
    check('replay do link → 400', replay.status === 400);
  }
}
for (const [n, ok, d] of results)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`);
process.exit(results.every((r) => r[1]) ? 0 : 1);
