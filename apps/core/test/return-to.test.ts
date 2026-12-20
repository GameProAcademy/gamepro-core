/** Volta automática para a plataforma de origem quando o login começado nela se perde no caminho. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  PASSWORD,
  REDIRECT,
  authorizeUrl,
  location,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
const BACK = 'https://insights.test/login';

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  await h.db.query(
    `update oauth_clients set initiate_login_uri = $1 where client_id = 'cs2pro-web'`,
    [BACK],
  );
  await seedUser(h, 'back@example.com');
});
afterAll(async () => h?.close());

/** Abre o login pedido pela plataforma (cs2pro-web) e devolve o uid. */
async function startFromPlatform(b: Browser): Promise<string> {
  const res = await b.request(
    authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge, state: 'x' }),
  );
  const loc = location(res);
  const page = await b.request(loc);
  expect(page.status).toBe(200);
  return new URL(loc, h.base).pathname.split('/')[2] ?? '';
}

async function signInAtId(b: Browser): Promise<string> {
  let res = await b.request('/account/login');
  let loc = location(res);
  res = await b.request(loc);
  loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await b.request(loc);
  res = await b.post(`/interaction/${uid}/login`, {
    email: 'back@example.com',
    password: PASSWORD,
  });
  loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith('https://') && !/\/account(\?|$)/.test(loc); i++) {
    loc = location(await b.request(loc));
  }
  return loc;
}

describe('volta para a plataforma', () => {
  it('login pedido pela plataforma guarda de onde veio; perdido e feito direto no GamePro ID, volta para ela', async () => {
    const b = new Browser(h.base);
    await startFromPlatform(b);
    expect(b.jar.get('gp_return')).toBe('cs2pro-web');
    // A pessoa abandona esse login e entra direto em id.gamepro.gg.
    expect(await signInAtId(b)).toBe(BACK);
    expect(b.jar.has('gp_return')).toBe(false);
    // Da próxima vez que entrar direto no GamePro ID, fica no painel.
    const again = new Browser(h.base);
    expect(await signInAtId(again)).toMatch(/\/account$/);
  });

  it('login da plataforma concluído apaga o cookie: entrar depois no GamePro ID vai para o painel', async () => {
    const b = new Browser(h.base);
    const uid = await startFromPlatform(b);
    const res = await b.post(`/interaction/${uid}/login`, {
      email: 'back@example.com',
      password: PASSWORD,
    });
    let loc = location(res);
    for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
    expect(loc.startsWith(REDIRECT)).toBe(true);
    expect(b.jar.has('gp_return')).toBe(false);
  });

  it('sessão de login expirada e senha redefinida mostram "Voltar para…" e voltam sozinhas', async () => {
    const b = new Browser(h.base);
    await startFromPlatform(b);
    const err = await (
      await b.request('/oauth/authorize?client_id=nao-existe&response_type=code')
    ).text();
    expect(err).toContain('data-return-to-app');
    expect(err).toContain(`<meta http-equiv="refresh" content="3;url=${BACK}">`);
    // Tela de login já usada ou vencida (ex.: segundo clique em "Entrar"): também volta.
    const stale = await b.post('/interaction/nao-existe/login', {
      email: 'back@example.com',
      password: PASSWORD,
    });
    expect(stale.status).toBe(400);
    const staleHtml = await stale.text();
    expect(staleHtml).toContain('data-return-to-app');
    expect(staleHtml).toContain(`<meta http-equiv="refresh" content="3;url=${BACK}">`);
    // Sem ter vindo de uma plataforma: o botão de sempre, sem voltar sozinho.
    const plain = await (
      await new Browser(h.base).request('/oauth/authorize?client_id=nao-existe&response_type=code')
    ).text();
    expect(plain).not.toContain('data-return-to-app');
    expect(plain).not.toContain('http-equiv="refresh"');

    await b.post('/account/password/forgot?lang=en', { email: 'back@example.com' });
    const [mail] = await h.db.query<{ text_body: string }>(
      `select text_body from email_outbox where lower(to_address) = 'back@example.com' and template = 'password_reset' order by created_at desc limit 1`,
    );
    const token = /token=([A-Za-z0-9_-]{43})/.exec(mail?.text_body ?? '')?.[1] ?? '';
    const done = await b.post('/account/password/reset?lang=en', {
      token,
      password: `${PASSWORD} 2`,
      passwordConfirm: `${PASSWORD} 2`,
    });
    expect(done.status).toBe(200);
    const html = await done.text();
    expect(html).toContain('data-return-to-app');
    expect(html).toContain('Back to CS2 INSIGHTS');
  });

  it('CSP form-action deixa o login terminar na plataforma (o Chrome bloqueia redirecionamento após formulário)', async () => {
    await h.core.refreshClientOrigins();
    const b = new Browser(h.base);
    const res = await b.request(
      authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge, state: 'x' }),
    );
    const page = await b.request(location(res));
    const csp = page.headers.get('content-security-policy') ?? '';
    const formAction = /form-action ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(formAction).toContain("'self'");
    expect(formAction).toContain('https://insights.test');
    expect(formAction).not.toContain('evil');
  });

  it('endereço de volta só sai do cadastro do client: cookie forjado não leva a lugar nenhum', async () => {
    const b = new Browser(h.base);
    b.jar.set('gp_return', 'https%3A%2F%2Fevil.example');
    const err = await (
      await b.request('/oauth/authorize?client_id=nao-existe&response_type=code')
    ).text();
    expect(err).not.toContain('evil.example');
    expect(err).not.toContain('data-return-to-app');
  });
});
