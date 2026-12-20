import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, forgotRateLimit: 1000, linkRateLimit: 1000 });
  await seedPublicClient(h);
});
afterAll(async () => {
  await h?.close();
});

async function lastMail(email: string, template: string) {
  const rows = await h.db.query<{ text_body: string; locale: string }>(
    `select text_body, locale from email_outbox where lower(to_address) = lower($1) and template = $2
      order by created_at desc limit 1`,
    [email, template],
  );
  return rows[0];
}
function codeFrom(text: string): string {
  const m = /\b(\d{3}) (\d{3})\b/.exec(text);
  if (!m) throw new Error('sem código');
  return `${m[1]}${m[2]}`;
}
async function verifyEmail(email: string) {
  await h.db.query(
    `update user_emails set verified_at = now() where email_normalized = lower($1)`,
    [email],
  );
}
async function startInteraction(b: Browser, extra: Record<string, string> = {}) {
  const loc = location(
    await b.request(
      authorizeUrl({
        client_id: 'cs2pro-web',
        code_challenge: extra.challenge ?? pkcePair().challenge,
        ...extra,
      }),
    ),
  );
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await b.request(loc);
  return uid;
}
async function followToCode(b: Browser, res: Response): Promise<string> {
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
  const code = new URL(loc).searchParams.get('code');
  if (!code) throw new Error(`sem code: ${loc}`);
  return code;
}
async function enableMfaFor(email: string) {
  await verifyEmail(email);
  const b = new Browser(h.base);
  await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email });
  expect((await b.post('/account/security/mfa/start', { action: 'enable' })).status).toBe(200);
  const mail = await lastMail(email, 'mfa_code');
  const res = await b.post('/account/security/mfa/confirm', {
    action: 'enable',
    code: codeFrom(mail?.text_body ?? ''),
  });
  expect(res.status).toBe(200);
}

describe('painel da conta', () => {
  it('sem sessão manda para o login; com a sessão SSO mostra a conta', async () => {
    const anon = new Browser(h.base);
    const r = await anon.request('/account');
    expect(r.status).toBe(303);
    expect(location(r)).toContain('/account/login');
    const toAuthorize = location(await anon.request(location(r)));
    expect(toAuthorize).toContain('client_id=gamepro-account');
    expect(toAuthorize).toContain('code_challenge_method=S256');

    const id = await seedUser(h, 'panel@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'panel@example.com' });
    const page = await b.request('/account');
    expect(page.status).toBe(200);
    const html = await page.text();
    const [u] = await h.db.query<{ public_id: string }>(
      'select public_id from users where id = $1',
      [id],
    );
    expect(u?.public_id).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(html).toContain(`<code class="gp-id">${u?.public_id}</code>`);
    expect(html).not.toContain(id); // o UUID interno não aparece mais no painel
    expect(html).toContain('panel@example.com');
    expect(html).toContain('class="account"');
  });

  it('login completo pelo próprio painel (client gamepro-account) com validação de state', async () => {
    await seedUser(h, 'selflogin@example.com');
    const b = new Browser(h.base);
    let loc = location(await b.request('/account/login?lang=en'));
    loc = location(await b.request(loc));
    const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
    await b.request(loc);
    let res = await b.post(`/interaction/${uid}/login`, {
      email: 'selflogin@example.com',
      password: PASSWORD,
    });
    loc = location(res);
    for (let i = 0; i < 8 && !loc.includes('/account/callback'); i++)
      loc = location(await b.request(loc));
    res = await b.request(loc);
    expect(location(res)).toBe('/account');
    expect((await b.request('/account')).status).toBe(200);
    // callback com state forjado não aceita
    const forged = await new Browser(h.base).request('/account/callback?code=x&state=forged');
    expect(location(forged)).toBe('/account/login');
  });

  it('ativar MFA exige e-mail verificado e Origin do próprio GamePro ID', async () => {
    await seedUser(h, 'origin@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'origin@example.com' });
    expect((await b.post('/account/security/mfa/start', { action: 'enable' })).status).toBe(422);
    await verifyEmail('origin@example.com');
    const evil = await b.request('/account/security/mfa/start', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://evil.example',
      },
      body: 'action=enable',
    });
    expect(evil.status).toBe(403);
  });
});

describe('MFA por código enviado por e-mail', () => {
  it('ativação: código errado falha, certo ativa e avisa por e-mail; código guardado só como HMAC', async () => {
    await seedUser(h, 'mfa-on@example.com');
    await verifyEmail('mfa-on@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'mfa-on@example.com' });
    expect((await b.post('/account/security/mfa/start', { action: 'enable' })).status).toBe(200);
    const mail = await lastMail('mfa-on@example.com', 'mfa_code');
    const code = codeFrom(mail?.text_body ?? '');
    expect(JSON.stringify(await h.db.query('select * from mfa_challenges'))).not.toContain(code);
    const wrong = await b.post('/account/security/mfa/confirm', {
      action: 'enable',
      code: code === '000000' ? '111111' : '000000',
    });
    expect(wrong.status).toBe(401);
    const ok = await b.post('/account/security/mfa/confirm', { action: 'enable', code });
    expect(ok.status).toBe(200);
    const [u] = await h.db.query<{ mfa_email_enabled: boolean }>(
      `select u.mfa_email_enabled from users u join user_emails e on e.user_id = u.id where e.email_normalized = 'mfa-on@example.com'`,
    );
    expect(u?.mfa_email_enabled).toBe(true);
    expect(await lastMail('mfa-on@example.com', 'mfa_enabled')).toBeTruthy();
    // reuso do mesmo código não desfaz/refaz nada
    expect((await b.post('/account/security/mfa/confirm', { action: 'enable', code })).status).toBe(
      401,
    );
  });

  it('login com MFA: senha leva à tela do código; só o código certo conclui; amr inclui otp', async () => {
    await seedUser(h, 'mfa-login@example.com');
    await enableMfaFor('mfa-login@example.com');
    const b = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const uid = await startInteraction(b, { challenge });
    const res = await b.post(`/interaction/${uid}/login`, {
      email: 'mfa-login@example.com',
      password: PASSWORD,
    });
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`/interaction/${uid}/mfa`);
    const form = await b.request(`/interaction/${uid}/mfa`);
    expect(form.status).toBe(200);
    expect(await form.text()).toContain('m***n@example.com');
    const code = codeFrom((await lastMail('mfa-login@example.com', 'mfa_code'))?.text_body ?? '');
    expect((await b.post(`/interaction/${uid}/mfa`, { code: '12345x' })).status).toBe(401);
    const done = await b.post(`/interaction/${uid}/mfa`, {
      code: `${code.slice(0, 3)} ${code.slice(3)}`,
    });
    const authCode = await followToCode(b, done);
    const tokens = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code: authCode,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as { id_token: string };
    const claims = decodeJwt(tokens.id_token);
    expect(claims.amr).toEqual(['pwd', 'otp']);
  });

  it('5 erros travam o código; reenvio gera outro que funciona; o antigo não vale mais', async () => {
    await seedUser(h, 'mfa-lock@example.com');
    await enableMfaFor('mfa-lock@example.com');
    const b = new Browser(h.base);
    b.jar.set('gamepro_locale', 'pt-BR');
    const uid = await startInteraction(b);
    await b.post(`/interaction/${uid}/login`, {
      email: 'mfa-lock@example.com',
      password: PASSWORD,
    });
    const first = codeFrom((await lastMail('mfa-lock@example.com', 'mfa_code'))?.text_body ?? '');
    const bad = first === '999999' ? '888888' : '999999';
    const statuses: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await b.post(`/interaction/${uid}/mfa`, { code: bad });
      statuses.push((await r.text()).includes('bloqueado') ? 'locked' : 'invalid');
    }
    expect(statuses).toEqual(['invalid', 'invalid', 'invalid', 'invalid', 'locked']);
    expect((await b.post(`/interaction/${uid}/mfa`, { code: first })).status).toBe(401);
    expect((await b.post(`/interaction/${uid}/mfa/resend`, {})).status).toBe(200);
    const second = codeFrom((await lastMail('mfa-lock@example.com', 'mfa_code'))?.text_body ?? '');
    const ok = await b.post(`/interaction/${uid}/mfa`, { code: second });
    expect(ok.status).toBe(303);
  });

  it('código de uma interação não serve em outra; sem cookie da interação não há tela de código', async () => {
    await seedUser(h, 'mfa-bind@example.com');
    await enableMfaFor('mfa-bind@example.com');
    const a = new Browser(h.base);
    const uidA = await startInteraction(a);
    await a.post(`/interaction/${uidA}/login`, {
      email: 'mfa-bind@example.com',
      password: PASSWORD,
    });
    const codeA = codeFrom((await lastMail('mfa-bind@example.com', 'mfa_code'))?.text_body ?? '');
    const b = new Browser(h.base);
    const uidB = await startInteraction(b);
    // B nunca passou pela senha: não há desafio para a interação B
    const r = await b.post(`/interaction/${uidB}/mfa`, { code: codeA });
    expect(r.status).toBe(303);
    expect(location(r)).toBe(`/interaction/${uidB}`);
    // atacante sem o cookie da interação A
    expect(
      (await new Browser(h.base).post(`/interaction/${uidA}/mfa`, { code: codeA })).status,
    ).toBe(400);
  });

  it('limite de 5 códigos por hora', async () => {
    await seedUser(h, 'mfa-rate@example.com');
    await enableMfaFor('mfa-rate@example.com'); // 1 código (ativação)
    const b = new Browser(h.base);
    const uid = await startInteraction(b);
    await b.post(`/interaction/${uid}/login`, {
      email: 'mfa-rate@example.com',
      password: PASSWORD,
    }); // 2
    const codes: number[] = [];
    for (let i = 0; i < 4; i++)
      codes.push((await b.post(`/interaction/${uid}/mfa/resend`, {})).status);
    expect(codes).toEqual([200, 200, 200, 429]);
  });

  it('desativar MFA exige código e avisa por e-mail', async () => {
    await seedUser(h, 'mfa-off@example.com');
    await enableMfaFor('mfa-off@example.com');
    const b = new Browser(h.base);
    const uid = await startInteraction(b);
    await b.post(`/interaction/${uid}/login`, { email: 'mfa-off@example.com', password: PASSWORD });
    const c1 = codeFrom((await lastMail('mfa-off@example.com', 'mfa_code'))?.text_body ?? '');
    await followToCode(b, await b.post(`/interaction/${uid}/mfa`, { code: c1 }));
    expect((await b.post('/account/security/mfa/start', { action: 'disable' })).status).toBe(200);
    const c2 = codeFrom((await lastMail('mfa-off@example.com', 'mfa_code'))?.text_body ?? '');
    expect(
      (await b.post('/account/security/mfa/confirm', { action: 'disable', code: c2 })).status,
    ).toBe(200);
    expect(await lastMail('mfa-off@example.com', 'mfa_disabled')).toBeTruthy();
  });
});

describe('autologin: link de acesso por e-mail', () => {
  function tokenFrom(text: string, uid: string): string {
    const m = new RegExp(`/interaction/${uid}/link/confirm\\?token=([A-Za-z0-9_-]{43})`).exec(text);
    if (!m?.[1]) throw new Error('sem link');
    return m[1];
  }

  it('fluxo completo no mesmo navegador; GET não consome; reuso falha; amr = email', async () => {
    await seedUser(h, 'link@example.com');
    const b = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const uid = await startInteraction(b, { challenge });
    const sent = await b.post(`/interaction/${uid}/link`, { email: 'link@example.com' });
    expect(sent.status).toBe(200);
    const token = tokenFrom(
      (await lastMail('link@example.com', 'login_link'))?.text_body ?? '',
      uid,
    );
    expect((await b.request(`/interaction/${uid}/link/confirm?token=${token}`)).status).toBe(200);
    const done = await b.post(`/interaction/${uid}/link/confirm`, { token });
    const authCode = await followToCode(b, done);
    const tokens = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code: authCode,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as { id_token: string };
    expect(decodeJwt(tokens.id_token).amr).toEqual(['email']);
    expect((await b.post(`/interaction/${uid}/link/confirm`, { token })).status).toBe(400);
  });

  it('outro navegador não entra e não gasta o link', async () => {
    await seedUser(h, 'link-steal@example.com');
    const victim = new Browser(h.base);
    const uid = await startInteraction(victim);
    await victim.post(`/interaction/${uid}/link`, { email: 'link-steal@example.com' });
    const token = tokenFrom(
      (await lastMail('link-steal@example.com', 'login_link'))?.text_body ?? '',
      uid,
    );
    const attacker = new Browser(h.base);
    const r = await attacker.post(`/interaction/${uid}/link/confirm`, { token });
    expect(r.status).toBe(400);
    // o dono ainda consegue usar
    expect((await victim.post(`/interaction/${uid}/link/confirm`, { token })).status).toBe(303);
  });

  it('link de uma interação não funciona em outra', async () => {
    await seedUser(h, 'link-ctx@example.com');
    const b = new Browser(h.base);
    const uid1 = await startInteraction(b);
    await b.post(`/interaction/${uid1}/link`, { email: 'link-ctx@example.com' });
    const token = tokenFrom(
      (await lastMail('link-ctx@example.com', 'login_link'))?.text_body ?? '',
      uid1,
    );
    const uid2 = await startInteraction(b);
    expect((await b.post(`/interaction/${uid2}/link/confirm`, { token })).status).toBe(400);
  });

  it('mesma resposta para conta inexistente e conta com MFA; nenhum link é enviado a elas', async () => {
    await seedUser(h, 'link-mfa@example.com');
    await enableMfaFor('link-mfa@example.com');
    const b = new Browser(h.base);
    const uid = await startInteraction(b);
    const a = await (
      await b.post(`/interaction/${uid}/link`, { email: 'nobody-link@example.com' })
    ).text();
    const c = await (
      await b.post(`/interaction/${uid}/link`, { email: 'link-mfa@example.com' })
    ).text();
    expect(a).toBe(c);
    expect(await lastMail('link-mfa@example.com', 'login_link')).toBeUndefined();
    expect(await lastMail('nobody-link@example.com', 'login_link')).toBeUndefined();
  });
});

describe('amr no ID token de cada caminho de login', () => {
  async function idTokenAmr(code: string, verifier: string): Promise<unknown> {
    const res = await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: 'cs2pro-web',
      code_verifier: verifier,
    });
    return decodeJwt(((await res.json()) as { id_token: string }).id_token).amr;
  }

  it('cadastro conclui com amr [pwd]', async () => {
    const b = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const uid = await startInteraction(b, { challenge });
    await b.request(`/interaction/${uid}?mode=register`);
    const res = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Amr Reg',
      gameNick: 'Nick01',
      email: 'amr-register@example.com',
      password: PASSWORD,
      locale: 'pt-BR',
    });
    expect(res.status).toBe(303);
    expect(await idTokenAmr(await followToCode(b, res), verifier)).toEqual(['pwd']);
  });

  it('login só com senha conclui com amr [pwd]', async () => {
    await seedUser(h, 'amr-pwd@example.com');
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), {
      challenge,
      email: 'amr-pwd@example.com',
    });
    expect(await idTokenAmr(code, verifier)).toEqual(['pwd']);
  });
});
