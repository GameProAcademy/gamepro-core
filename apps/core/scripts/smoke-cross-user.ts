/**
 * Isolamento entre usuários (E2E num ambiente publicado). Dois usuários descartáveis, A e B, cada um no seu
 * "navegador". Prova pela aplicação que um não lê, não altera e não derruba os dados/sessões do outro.
 *
 * Como em smoke-staging-mfa.ts, tokens de e-mail são pedidos com `NEED <arquivo> <email> <template>` e lidos
 * do outbox pelo operador (MAIL_TRANSPORT=outbox não envia nada).
 *
 *   STAGING_URL=https://... SMOKE_CLIENT_ID=... SMOKE_REDIRECT=https://... tsx scripts/smoke-cross-user.ts
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { Browser, location, pkcePair } from '../test/harness.js';

const base = process.env.STAGING_URL ?? '';
const clientId = process.env.SMOKE_CLIENT_ID ?? '';
const REDIRECT = process.env.SMOKE_REDIRECT ?? '';
if (!base.startsWith('https://') || !clientId || !REDIRECT.startsWith('https://')) {
  throw new Error('STAGING_URL, SMOKE_CLIENT_ID e SMOKE_REDIRECT (https) são obrigatórios');
}
const DIR = '/tmp/stg-xuser';
mkdirSync(DIR, { recursive: true, mode: 0o700 });

const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, d?: string) => {
  results.push([n, ok, d]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${d})` : ''}`);
};

async function need(file: string, email: string, template: string): Promise<string> {
  const p = `${DIR}/${file}`;
  rmSync(p, { force: true });
  console.log(`NEED ${file} ${email} ${template}`);
  for (let i = 0; i < 600; i++) {
    if (existsSync(p)) {
      const v = readFileSync(p, 'utf8').trim();
      rmSync(p, { force: true });
      if (v) return v;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`timeout esperando ${file}`);
}

async function token(body: Record<string, string>) {
  const r = await fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...body }).toString(),
  });
  return { status: r.status, json: (await r.json()) as Record<string, string> };
}

async function userinfo(access: string) {
  const r = await fetch(`${base}/oauth/userinfo`, {
    headers: { authorization: `Bearer ${access}` },
  });
  return {
    status: r.status,
    json: r.status === 200 ? ((await r.json()) as Record<string, string>) : {},
  };
}

async function startInteraction(b: Browser, challenge: string): Promise<string> {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'openid email profile offline_access',
    redirect_uri: REDIRECT,
    state: randomBytes(8).toString('hex'),
    nonce: randomBytes(8).toString('hex'),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
  });
  const loc = location(await b.request(`/oauth/authorize?${q}`));
  const uid = new URL(loc, base).pathname.split('/')[2] ?? '';
  await b.request(loc);
  return uid;
}

async function followToCode(b: Browser, res: Response): Promise<string> {
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
  return new URL(loc).searchParams.get('code') ?? '';
}

interface Session {
  b: Browser;
  email: string;
  sub: string;
  access: string;
  refresh: string;
}

async function register(label: string): Promise<Session> {
  const b = new Browser(base);
  const email = `xuser-${label}-${randomBytes(4).toString('hex')}@example.com`;
  const { verifier, challenge } = pkcePair();
  const uid = await startInteraction(b, challenge);
  await b.request(`/interaction/${uid}?mode=register`);
  const res = await b.post(`/interaction/${uid}/register`, {
    displayName: `Xuser ${label}`,
    email,
    password: randomBytes(18).toString('base64url'),
    locale: 'pt-BR',
  });
  const code = await followToCode(b, res);
  const t = await token({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  });
  return {
    b,
    email,
    sub: String(decodeJwt(t.json.id_token ?? '').sub),
    access: t.json.access_token ?? '',
    refresh: t.json.refresh_token ?? '',
  };
}

const A = await register('a');
const B = await register('b');
check('A e B cadastrados com sub distintos', !!A.sub && !!B.sub && A.sub !== B.sub);
check('ambos receberam refresh token', !!A.refresh && !!B.refresh);

// 1) Leitura: cada token só devolve o próprio dono.
const uiA = await userinfo(A.access);
const uiB = await userinfo(B.access);
check('userinfo de A devolve só A', uiA.json.sub === A.sub && uiA.json.email === A.email);
check('userinfo de B devolve só B', uiB.json.sub === B.sub && uiB.json.email === B.email);

// 2) Painel: a sessão de cada um mostra só a própria conta (não há rota que receba id de usuário).
const panelA = await (await A.b.request('/account')).text();
const panelB = await (await B.b.request('/account')).text();
check('painel de A mostra A e não B', panelA.includes(A.email) && !panelA.includes(B.email));
check('painel de B mostra B e não A', panelB.includes(B.email) && !panelB.includes(A.email));
const probe = await A.b.request(`/account?user=${B.sub}&id=${B.sub}&sub=${B.sub}`);
const probeHtml = await probe.text();
check('parâmetros com o id de B não mudam o painel de A', !probeHtml.includes(B.email));

// 3) Link de acesso emitido para A não funciona na interação de B. O link só existe em interação de
// login (sem sessão), então cada lado usa um navegador novo.
const LA = new Browser(base);
const LB = new Browser(base);
const pkA = pkcePair();
const uidA = await startInteraction(LA, pkA.challenge);
const linkReq = await LA.post(`/interaction/${uidA}/link`, { email: A.email });
check('pedido de link de A → 200', linkReq.status === 200, String(linkReq.status));
const linkUrl = await need('link', A.email, 'login_link');
const tk = new URL(linkUrl).searchParams.get('token') ?? '';
const uidB = await startInteraction(LB, pkcePair().challenge);
const cross = await LB.post(`/interaction/${uidB}/link/confirm`, { token: tk });
check('token de A na interação de B → recusado', cross.status >= 400, String(cross.status));
const own = await LA.post(`/interaction/${uidA}/link/confirm`, { token: tk });
const codeA = await followToCode(LA, own);
const tA = await token({
  grant_type: 'authorization_code',
  code: codeA,
  redirect_uri: REDIRECT,
  code_verifier: pkA.verifier,
});
check(
  'o mesmo token ainda entra na conta de A (a recusa foi pela amarração)',
  String(decodeJwt(tA.json.id_token ?? '').sub) === A.sub,
);

// 4) Alteração: trocar a senha de A revoga só as sessões de A.
const forgot = await new Browser(base).post('/account/password/forgot', { email: A.email });
check('pedido de recuperação de A → 200', forgot.status === 200);
const resetTk = await need('reset', A.email, 'password_reset');
const done = await new Browser(base).post('/account/password/reset', {
  token: resetTk,
  password: randomBytes(18).toString('base64url'),
});
check('troca de senha de A → 200', done.status === 200);
check('access token de A revogado', (await userinfo(A.access)).status === 401);
check(
  'refresh token de A revogado',
  (await token({ grant_type: 'refresh_token', refresh_token: A.refresh })).status === 400,
);
const uiB2 = await userinfo(B.access);
check('access token de B continua válido e é de B', uiB2.status === 200 && uiB2.json.sub === B.sub);
const rB = await token({ grant_type: 'refresh_token', refresh_token: B.refresh });
check(
  'refresh token de B continua válido e é de B',
  rB.status === 200 && String(decodeJwt(rB.json.id_token ?? '').sub) === B.sub,
);
check('painel de B continua aberto', (await B.b.request('/account')).status === 200);

const failed = results.filter((r) => !r[1]).length;
console.log(`RESULT ${results.length - failed}/${results.length} A=${A.email} B=${B.email}`);
process.exit(failed ? 1 : 0);
