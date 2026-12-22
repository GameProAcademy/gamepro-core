/** Criar conta com FACEIT; contas nas plataformas (avisos assinados); painel "Minhas plataformas". */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FaceitClient } from '../src/identity/faceit.js';
import { appAccessFor } from '../src/identity/app-access.js';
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
let product: Server;
const received: { type: string; sub: string; aud: string; data: Record<string, unknown> }[] = [];
let answer = 'created';
let deleteAnswer = 'deleted';

/** "code" = "<faceitId>|<email>|<verified 1/0>|<nick>". */
const fake: FaceitClient = {
  authorizeUrl: (state) => `https://faceit.test/authorize?state=${encodeURIComponent(state)}`,
  exchange: async (code) => code,
  profile: async (token) => {
    const [id = '', email = '', verified = '0', nick = 'Nick'] = token.split('|');
    return { id, nickname: nick, email: email || null, emailVerified: verified === '1' };
  },
};

async function openLogin(b: Browser): Promise<string> {
  const res = await b.request(
    authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge, state: 'x' }),
  );
  const loc = location(res);
  expect((await b.request(loc)).status).toBe(200);
  return new URL(loc, h.base).pathname.split('/')[2] ?? '';
}
async function faceit(b: Browser, uid: string, code: string): Promise<Response> {
  const start = await b.request(`/interaction/${uid}/faceit`);
  const state = new URL(location(start)).searchParams.get('state') ?? '';
  const cb = await b.request(
    `/auth/faceit/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
  );
  return b.request(location(cb));
}
async function follow(b: Browser, res: Response): Promise<string> {
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
  return loc;
}
async function userIdOf(email: string): Promise<string> {
  const [r] = await h.db.query<{ user_id: string }>(
    `select user_id from user_emails where email_normalized = $1`,
    [email],
  );
  return r?.user_id ?? '';
}

beforeAll(async () => {
  const jwks = () => createRemoteJWKSet(new URL(`${h.base}/oauth/jwks`));
  product = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      const token = new URLSearchParams(body).get('event_token') ?? '';
      void jwtVerify(token, jwks(), { issuer: h.base, typ: 'gamepro-event+jwt' })
        .then(({ payload }) => {
          const ev = payload['event'] as { type: string; data: Record<string, unknown> };
          received.push({
            type: ev.type,
            sub: String(payload.sub),
            aud: String(payload.aud),
            data: ev.data,
          });
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ result: ev.type === 'account.delete' ? deleteAnswer : answer }));
        })
        .catch(() => {
          res.statusCode = 400;
          res.end();
        });
    });
  });
  await new Promise<void>((r) => product.listen(0, '127.0.0.1', () => r()));
  h = await startHarness({ loginRateLimit: 1000, faceitClient: fake });
  await seedPublicClient(h);
  await h.db.query(`update oauth_clients set events_uri = $1 where client_id = 'cs2pro-web'`, [
    `http://127.0.0.1:${(product.address() as AddressInfo).port}/events`,
  ]);
  await seedUser(h, 'player@example.com');
});
afterAll(async () => {
  await h?.close();
  await new Promise<void>((r) => product.close(() => r()));
});

describe('Criar conta com FACEIT', () => {
  it('e-mail confirmado pela FACEIT e livre: tela curta, conta sem senha, FACEIT ligado, conta nas plataformas', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const page = await faceit(
      b,
      uid,
      '11111111-2222-4333-8444-555555555555|new@faceit.test|1|Fragger',
    );
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('data-faceit-register');
    expect(html).toContain('value="Fragger"');
    // Sem os Termos: recusa e não cria nada.
    const refused = await b.post(`/interaction/${uid}/faceit/register`, {
      displayName: 'Fragger',
      gameNick: 'Nick01',
      locale: 'en',
    });
    expect(refused.status).toBe(422);
    expect(await userIdOf('new@faceit.test')).toBe('');
    const ok = await b.post(`/interaction/${uid}/faceit/register`, {
      displayName: 'Fragger',
      gameNick: 'Nick01',
      locale: 'en',
      terms: 'on',
    });
    expect(ok.status).toBe(303);
    expect(new URL(await follow(b, ok)).searchParams.get('code')).toBeTruthy();
    const id = await userIdOf('new@faceit.test');
    expect(id).not.toBe('');
    const [u] = await h.db.query<{
      verified: boolean;
      creds: number;
      faceit: string;
      consents: number;
    }>(
      `select (select verified_at is not null from user_emails where user_id = $1) as verified,
              (select count(*)::int from credentials where user_id = $1) as creds,
              (select subject from user_external_identities where user_id = $1) as faceit,
              (select count(*)::int from user_consents where user_id = $1) as consents`,
      [id],
    );
    expect(u).toEqual({
      verified: true,
      creds: 0,
      faceit: '11111111-2222-4333-8444-555555555555',
      consents: 2,
    });
    // Conta criada na plataforma por aviso assinado, sem e-mail.
    const ev = received.find((r) => r.sub === id && r.type === 'account.provision');
    expect(ev?.aud).toBe('cs2pro-web');
    expect(ev?.data).toMatchObject({
      email: 'new@faceit.test',
      email_verified: true,
      name: 'Fragger',
    });
    const [pa] = await h.db.query<{ status: string }>(
      `select status from user_product_accounts where user_id = $1 and app_key = 'cs2pro'`,
      [id],
    );
    expect(pa?.status).toBe('active');
  });

  it('e-mail confirmado de um GamePro ID existente: liga a FACEIT a essa conta e entra (senha continua valendo)', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const page = await faceit(
      b,
      uid,
      '22222222-2222-4333-8444-555555555555|player@example.com|1|X',
    );
    expect(page.status).toBe(303);
    expect(new URL(await follow(b, page)).searchParams.get('code')).toBeTruthy();
    const id = await userIdOf('player@example.com');
    const [link] = await h.db.query<{ user_id: string }>(
      `select user_id from user_external_identities where subject = '22222222-2222-4333-8444-555555555555'`,
    );
    expect(link?.user_id).toBe(id);
    const [cred] = await h.db.query<{ n: number }>(
      'select count(*)::int as n from credentials where user_id = $1',
      [id],
    );
    expect(cred?.n).toBe(1);
    const [a] = await h.db.query<{ metadata: { via: string } }>(
      `select metadata from audit_logs where action = 'auth.faceit_link' and actor_user_id = $1 order by occurred_at desc limit 1`,
      [id],
    );
    expect(a?.metadata.via).toBe('verified_email');
  });

  it('não une sozinho: conta da equipe, conta com duas etapas, ou e-mail não confirmado pela FACEIT', async () => {
    const staff = await seedUser(h, 'staff@example.com');
    await h.db.query(`insert into admin_role_assignments (user_id, role) values ($1, 'auditor')`, [
      staff,
    ]);
    const mfa = await seedUser(h, 'mfa@example.com');
    await h.db.query('update users set mfa_email_enabled = true where id = $1', [mfa]);
    await seedUser(h, 'plain@example.com');
    const cases: [string, string][] = [
      ['33333333-0000-4333-8444-000000000001', 'staff@example.com|1'],
      ['33333333-0000-4333-8444-000000000002', 'mfa@example.com|1'],
      ['33333333-0000-4333-8444-000000000003', 'plain@example.com|0'],
    ];
    for (const [sub, rest] of cases) {
      const b = new Browser(h.base);
      const uid = await openLogin(b);
      const page = await faceit(b, uid, `${sub}|${rest}|X`);
      expect(page.status).toBe(200);
      const none = await h.db.query('select 1 from user_external_identities where subject = $1', [
        sub,
      ]);
      expect(none).toHaveLength(0);
    }
  });

  it('e-mail não confirmado pela FACEIT: não oferece criar conta', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    const page = await faceit(b, uid, '33333333-2222-4333-8444-555555555555|x@faceit.test|0|X');
    const html = await page.text();
    expect(html).not.toContain('data-faceit-register');
    expect(html).toContain('not linked to a GamePro ID yet');
    const post = await b.post(`/interaction/${uid}/faceit/register`, {
      displayName: 'X',
      gameNick: 'Nick01',
      locale: 'en',
      terms: 'on',
    });
    expect(post.status).toBe(400);
  });
});

describe('Cadastro normal também cria a conta nas plataformas', () => {
  it('registro por e-mail e senha avisa a plataforma', async () => {
    const b = new Browser(h.base);
    const uid = await openLogin(b);
    await b.request(`/interaction/${uid}?mode=register`);
    const res = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Novo',
      gameNick: 'Nick01',
      email: 'novo@example.com',
      password: 'uma-senha-bem-longa-9',
      locale: 'pt-BR',
    });
    expect(res.status).toBe(303);
    const id = await userIdOf('novo@example.com');
    expect(received.some((r) => r.sub === id && r.type === 'account.provision')).toBe(true);
  });
});

describe('Minhas plataformas', () => {
  it('lista, inativa (bloqueia a entrada), reativa e exclui com confirmação', async () => {
    const id = await userIdOf('player@example.com');
    await h.db.query(
      `insert into user_product_accounts (user_id, app_key, status) values ($1, 'cs2pro', 'active')`,
      [id],
    );
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, password: PASSWORD });
    const page = await (await b.request('/account/platforms?lang=en')).text();
    expect(page).toContain('data-platform="cs2pro" data-status="active"');
    // Botão "Acessar": abre a plataforma (origem do initiate_login_uri) em nova guia.
    await h.db.query(
      `update oauth_clients set initiate_login_uri = 'https://insights.example/login' where client_id = 'cs2pro-web'`,
    );
    const withLaunch = await (await b.request('/account/platforms?lang=en')).text();
    expect(withLaunch).toContain(
      'href="https://insights.example/" target="_blank" rel="noopener noreferrer" data-launch="cs2pro"',
    );
    expect(withLaunch).toContain('>Open <span');
    // "Acessar" e "Inativar" na mesma linha.
    expect(withLaunch).toMatch(
      /<div class="platform-actions"><a class="btn btn-launch"[^]*?deactivate[^]*?<\/form><\/div>/,
    );
    const post = (path: string, body = '') =>
      b.request(path, {
        method: 'POST',
        headers: { origin: h.base, 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });
    expect(location(await post('/account/platforms/cs2pro/deactivate'))).toContain(
      'done=deactivated',
    );
    expect(received.at(-1)).toMatchObject({ type: 'account.deactivate', sub: id });
    expect((await appAccessFor(h.db, id, 'cs2pro')).source).toBe('user_disabled');
    expect(location(await post('/account/platforms/cs2pro/reactivate'))).toContain(
      'done=reactivated',
    );
    expect(received.at(-1)).toMatchObject({ type: 'account.reactivate', sub: id });
    expect((await appAccessFor(h.db, id, 'cs2pro')).allowed).toBe(true);
    // A plataforma pode recusar excluir (ex.: dono de um time): conta continua ativa, com aviso.
    deleteAnswer = 'blocked';
    await post('/account/platforms/cs2pro/delete', 'confirm=yes');
    expect(await (await b.request('/account/platforms?lang=en')).text()).toContain(
      'data-delete-blocked',
    );
    expect((await appAccessFor(h.db, id, 'cs2pro')).allowed).toBe(true);
    deleteAnswer = 'deleted';
    // Excluir exige a confirmação.
    expect(location(await post('/account/platforms/cs2pro/delete'))).toContain('done=confirm');
    expect(location(await post('/account/platforms/cs2pro/delete', 'confirm=yes'))).toContain(
      'done=deleting',
    );
    expect(received.at(-1)).toMatchObject({ type: 'account.delete', sub: id });
    const [pa] = await h.db.query<{ status: string }>(
      `select status from user_product_accounts where user_id = $1 and app_key = 'cs2pro'`,
      [id],
    );
    expect(pa?.status).toBe('deleted');
    // Sem Origin: recusado.
    const csrf = await b.request('/account/platforms/cs2pro/reactivate', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: '',
    });
    expect(csrf.status).toBe(403);
  });

  it('plataforma fora do ar: o aviso fica na fila e é reenviado depois', async () => {
    answer = 'created';
    const id = await seedUser(h, 'queue@example.com');
    await h.db.query(
      `update oauth_clients set events_uri = 'http://127.0.0.1:9/down' where client_id = 'cs2pro-web'`,
    );
    const { enqueueAccountEvent, deliverDueEvents, jwksSigner } =
      await import('../src/identity/platform-accounts.js');
    await enqueueAccountEvent(h.db, id, 'account.provision');
    const signer = await jwksSigner(h.base, h.env.OIDC_JWKS);
    expect(await deliverDueEvents(h.db, signer)).toBe(0);
    const [ev] = await h.db.query<{ status: string; attempts: number }>(
      `select status, attempts from product_events where user_id = $1`,
      [id],
    );
    expect(ev).toEqual({ status: 'pending', attempts: 1 });
  });

  it('mudar nome ou país no GamePro ID avisa as plataformas sem mudar o estado da conta', async () => {
    await h.db.query(`update oauth_clients set events_uri = $1 where client_id = 'cs2pro-web'`, [
      `http://127.0.0.1:${(product.address() as AddressInfo).port}/events`,
    ]);
    const id = await seedUser(h, 'update@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'update@example.com' });
    // Inativa no CS2 INSIGHTS (depois de entrar, para a sessão existir).
    await h.db.query(
      `insert into user_product_accounts (user_id, app_key, status) values ($1, 'cs2pro', 'inactive')
       on conflict (user_id, app_key) do update set status = 'inactive'`,
      [id],
    );
    const res = await b.request('/account/profile/names', {
      method: 'POST',
      headers: { origin: h.base, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'displayName=Nome+Novo&gameNick=NickNovo',
    });
    expect(res.status).toBe(200);
    const ev = received.filter((r) => r.sub === id).at(-1);
    expect(ev).toMatchObject({
      type: 'account.update',
      data: { name: 'Nome Novo', nickname: 'NickNovo' },
    });
    const [pa] = await h.db.query<{ status: string }>(
      `select status from user_product_accounts where user_id = $1 and app_key = 'cs2pro'`,
      [id],
    );
    expect(pa?.status).toBe('inactive');
  });

  it('exclusão em andamento: pergunta de novo depois de uma hora até a plataforma terminar', async () => {
    await h.db.query(`update oauth_clients set events_uri = $1 where client_id = 'cs2pro-web'`, [
      `http://127.0.0.1:${(product.address() as AddressInfo).port}/events`,
    ]);
    const id = await seedUser(h, 'slowdelete@example.com');
    await h.db.query(
      `insert into user_product_accounts (user_id, app_key, status, status_changed_at)
       values ($1, 'cs2pro', 'deleting', now() - interval '2 hours')`,
      [id],
    );
    deleteAnswer = 'deleted';
    await h.core.deliverPlatformEvents();
    const [pa] = await h.db.query<{ status: string }>(
      `select status from user_product_accounts where user_id = $1 and app_key = 'cs2pro'`,
      [id],
    );
    expect(pa?.status).toBe('deleted');
  });
});
