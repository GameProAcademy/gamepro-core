/**
 * E2E no staging: painel da conta, MFA por código no e-mail e autologin (link de acesso).
 *
 * Com MAIL_TRANSPORT=outbox nada é enviado; códigos e links ficam no email_outbox. O script pede cada um
 * imprimindo `NEED <arquivo> <email> <template>` e espera o operador gravar o valor em
 * /tmp/stg-mfa/<arquivo> (lido do outbox do staging; nunca commitado). Senhas são aleatórias e só
 * existem na memória do processo.
 *
 *   STAGING_URL=https://... tsx scripts/smoke-staging-mfa.ts
 * O client `staging-smoke` não é de nenhum produto e o acesso é negado (ADR-0012). Usar SMOKE_CLIENT_ID=gamepro-account e
 * SMOKE_REDIRECT=<STAGING_URL>/account/callback.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { decodeJwt } from 'jose';
import { Browser, REDIRECT as HARNESS_REDIRECT, location, pkcePair } from '../test/harness.js';

// Em produção não existe client com redirect localhost: SMOKE_REDIRECT aponta para o https do client de teste.
const REDIRECT = process.env.SMOKE_REDIRECT ?? HARNESS_REDIRECT;

const base = process.env.STAGING_URL ?? '';
if (!base.startsWith('https://')) throw new Error('STAGING_URL https obrigatório');
const DIR = '/tmp/stg-mfa';
const clientId = process.env.SMOKE_CLIENT_ID ?? 'staging-smoke';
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

function authorize(challenge: string, locale = 'pt-BR') {
  return `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'openid email profile',
    redirect_uri: REDIRECT,
    state: randomBytes(8).toString('hex'),
    nonce: randomBytes(8).toString('hex'),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ui_locales: locale,
  })}`;
}

async function startInteraction(b: Browser, challenge: string): Promise<string> {
  const loc = location(await b.request(authorize(challenge)));
  const uid = new URL(loc, base).pathname.split('/')[2] ?? '';
  await b.request(loc);
  return uid;
}

async function followToCode(b: Browser, res: Response): Promise<string> {
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
  return new URL(loc).searchParams.get('code') ?? '';
}

async function amrFor(code: string, verifier: string): Promise<unknown> {
  const t = await token({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  });
  return t.status === 200 ? decodeJwt(t.json.id_token ?? '').amr : `token ${t.status}`;
}

async function register(b: Browser, email: string, password: string) {
  const { verifier, challenge } = pkcePair();
  const uid = await startInteraction(b, challenge);
  await b.request(`/interaction/${uid}?mode=register`);
  const reg = await b.post(`/interaction/${uid}/register`, {
    displayName: 'MFA Smoke',
    gameNick: 'MfaSmoke',
    terms: 'on',
    email,
    password,
    locale: 'pt-BR',
  });
  const code = await followToCode(b, reg);
  return { status: reg.status, amr: await amrFor(code, verifier) };
}

const tag = randomBytes(4).toString('hex');
const mfaEmail = `mfa-${tag}@example.com`;
const linkEmail = `link-${tag}@example.com`;
const mfaPass = randomBytes(18).toString('base64url');
const linkPass = randomBytes(18).toString('base64url');

// 1) Conta A: cadastro, painel e e-mail verificado.
const a = new Browser(base);
const regA = await register(a, mfaEmail, mfaPass);
check(
  'cadastro A → 303 e amr [pwd]',
  regA.status === 303 && JSON.stringify(regA.amr) === '["pwd"]',
  JSON.stringify(regA.amr),
);

const anon = await new Browser(base).request('/account');
check(
  '/account sem sessão → login',
  anon.status === 303 && location(anon).includes('/account/login'),
);
const panel = await a.request('/account');
const panelHtml = await panel.text();
check(
  '/account com sessão SSO → 200 com o e-mail',
  panel.status === 200 && panelHtml.includes(mfaEmail),
);
const sec = await a.request('/account/security');
check('/account/security → 200', sec.status === 200);

const early = await a.post('/account/security/mfa/start', { action: 'enable' });
check('ativar MFA sem e-mail verificado → 422', early.status === 422, String(early.status));
const evil = await a.request('/account/security/mfa/start', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' },
  body: 'action=enable',
});
check('POST com Origin de fora → 403', evil.status === 403, String(evil.status));

const verifyTk = await need('verify', mfaEmail, 'verify_email');
const vr = await new Browser(base).post('/account/verify-email', { token: verifyTk });
check('verificação de e-mail → 200', vr.status === 200);

// 2) Ativação da MFA pelo painel.
check(
  'pedido de código de ativação → 200',
  (await a.post('/account/security/mfa/start', { action: 'enable' })).status === 200,
);
const enableCode = await need('enable', mfaEmail, 'mfa_code');
const wrongEnable = enableCode === '000000' ? '111111' : '000000';
check(
  'código errado na ativação → 401',
  (await a.post('/account/security/mfa/confirm', { action: 'enable', code: wrongEnable }))
    .status === 401,
);
check(
  'código certo ativa a MFA → 200',
  (await a.post('/account/security/mfa/confirm', { action: 'enable', code: enableCode })).status ===
    200,
);
check(
  'reuso do código de ativação → 401',
  (await a.post('/account/security/mfa/confirm', { action: 'enable', code: enableCode })).status ===
    401,
);

// 3) Login com MFA em outro navegador.
const m = new Browser(base);
const pk = pkcePair();
const uidM = await startInteraction(m, pk.challenge);
const pw = await m.post(`/interaction/${uidM}/login`, { email: mfaEmail, password: mfaPass });
check(
  'senha certa leva à tela do código',
  pw.status === 303 && location(pw) === `/interaction/${uidM}/mfa`,
  location(pw),
);
const mfaPage = await (await m.request(`/interaction/${uidM}/mfa`)).text();
check(
  'tela do código mostra e-mail mascarado',
  mfaPage.includes('@example.com') && !mfaPage.includes(mfaEmail),
);
const loginCode = await need('login', mfaEmail, 'mfa_code');
check(
  'sem cookie da interação → 400',
  (await new Browser(base).post(`/interaction/${uidM}/mfa`, { code: loginCode })).status === 400,
);
const wrongLogin = loginCode === '000000' ? '111111' : '000000';
check(
  'código errado no login → 401',
  (await m.post(`/interaction/${uidM}/mfa`, { code: wrongLogin })).status === 401,
);
const mfaDone = await m.post(`/interaction/${uidM}/mfa`, {
  code: `${loginCode.slice(0, 3)} ${loginCode.slice(3)}`,
});
const amrM = await amrFor(await followToCode(m, mfaDone), pk.verifier);
check(
  'código certo conclui; ID token amr [pwd, otp]',
  JSON.stringify(amrM) === '["pwd","otp"]',
  JSON.stringify(amrM),
);

// 4) Conta com MFA não recebe link: a resposta é a mesma de uma conta sem MFA (verificada no outbox).
const lm = new Browser(base);
const uidLm = await startInteraction(lm, pkcePair().challenge);
const linkMfa = await lm.post(`/interaction/${uidLm}/link`, { email: mfaEmail });
console.log(`CHECK-NO-LINK ${mfaEmail}`);

// 5) Conta B sem MFA: autologin pelo link.
const regB = await register(new Browser(base), linkEmail, linkPass);
check('cadastro B → 303', regB.status === 303);
const l = new Browser(base);
const pkL = pkcePair();
const uidL = await startInteraction(l, pkL.challenge);
const linkSent = await l.post(`/interaction/${uidL}/link`, { email: linkEmail });
const g = new Browser(base);
const uidG = await startInteraction(g, pkcePair().challenge);
const ghost = await g.post(`/interaction/${uidG}/link`, { email: `nobody-${tag}@example.com` });
check('pedido de link → 200', linkSent.status === 200);
const norm = async (r: Response, uid: string) => (await r.text()).replaceAll(uid, '<uid>');
const [bodyMfa, bodySent, bodyGhost] = [
  await norm(linkMfa, uidLm),
  await norm(linkSent, uidL),
  await norm(ghost, uidG),
];
check(
  'mesma resposta (status e HTML): conta com MFA x sem MFA x inexistente',
  linkMfa.status === 200 && ghost.status === 200 && bodyMfa === bodySent && bodySent === bodyGhost,
  `${linkMfa.status}/${linkSent.status}/${ghost.status}`,
);
const linkUrl = await need('link', linkEmail, 'login_link');
const linkPath = new URL(linkUrl).pathname + new URL(linkUrl).search;
check(
  'link aponta para esta interação',
  linkPath.startsWith(`/interaction/${uidL}/link/confirm?token=`),
);
const tk = new URL(linkUrl).searchParams.get('token') ?? '';
const getPage = await l.request(linkPath);
check('GET do link → 200 com botão, sem consumir', getPage.status === 200);
const other = await new Browser(base).post(`/interaction/${uidL}/link/confirm`, { token: tk });
check('link aberto em outro navegador → recusado', other.status >= 400, String(other.status));
const ok = await l.post(`/interaction/${uidL}/link/confirm`, { token: tk });
const amrL = await amrFor(await followToCode(l, ok), pkL.verifier);
check(
  'link no navegador certo entra; amr [email]',
  JSON.stringify(amrL) === '["email"]',
  JSON.stringify(amrL),
);
const replay = await l.post(`/interaction/${uidL}/link/confirm`, { token: tk });
check('replay do link → recusado', replay.status >= 400, String(replay.status));

const failed = results.filter((r) => !r[1]).length;
console.log(`RESULT ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
