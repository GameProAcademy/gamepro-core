/** Acesso por produto (ADR-0012): autenticação central, autorização por produto. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantRole } from '../src/billing/rbac.js';
import { createClient } from '../src/identity/clients.js';
import {
  appAccessFor,
  listAppAccess,
  setAppAccess,
  setProductRule,
} from '../src/identity/app-access.js';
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
const ids: Record<string, string> = {};

async function seedClient(clientId: string, applicationKey: string) {
  await createClient(
    h.db,
    h.box,
    { clientId, applicationKey, name: clientId, type: 'public', redirectUris: [REDIRECT] },
    { allowLoopback: true },
  );
}

/** Autoriza com sessão SSO já aberta (ou faz login) e devolve o redirect final para o app. */
async function authorizeOutcome(
  b: Browser,
  clientId: string,
  challenge: string,
  email: string,
): Promise<URL> {
  let res = await b.request(authorizeUrl({ client_id: clientId, code_challenge: challenge }));
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) {
    if (/\/interaction\/[^/?]+(\?.*)?$/.test(new URL(loc, h.base).pathname + '')) {
      const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
      res = await b.request(loc);
      if (res.status === 200) {
        res = await b.post(`/interaction/${uid}/login`, { email, password: PASSWORD });
      }
    } else {
      res = await b.request(loc);
    }
    loc = location(res);
  }
  return new URL(loc);
}

async function csrfOf(b: Browser, path: string): Promise<string> {
  const html = await (await b.request(path)).text();
  const m = /name="_csrf" value="([^"]+)"/.exec(html);
  if (!m?.[1]) throw new Error(`sem csrf em ${path}`);
  return m[1];
}

async function pid(id: string): Promise<string> {
  const [u] = await h.db.query<{ public_id: string }>('select public_id from users where id = $1', [
    id,
  ]);
  return u?.public_id ?? '';
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h); // cs2pro-web → cs2pro
  await seedClient('academy-web', 'academy');
  await seedClient('lobby-web', 'lobby');
  await seedClient('ghost-web', 'unknown-product');
  await seedClient('account-web', 'gamepro-account');
  for (const k of ['player', 'blocked', 'beta', 'admin', 'support', 'boss']) {
    ids[k] = await seedUser(h, `${k}@example.com`);
  }
  await grantRole(h.db, ids.admin ?? '', 'user_admin', null);
  await grantRole(h.db, ids.support ?? '', 'user_support', null);
  await grantRole(h.db, ids.boss ?? '', 'super_admin', null);
});
afterAll(async () => {
  await h?.close();
});

describe('regra de decisão', () => {
  it('estado inicial: Insights e Academy liberados; Community e Lobby reservados', async () => {
    const id = ids.player ?? '';
    expect((await appAccessFor(h.db, id, 'cs2pro')).allowed).toBe(true);
    expect((await appAccessFor(h.db, id, 'academy')).allowed).toBe(true);
    expect(await appAccessFor(h.db, id, 'community')).toMatchObject({
      allowed: false,
      source: 'default',
    });
    expect((await appAccessFor(h.db, id, 'lobby')).allowed).toBe(false);
  });

  it('produto desconhecido é negado; o painel do GamePro ID é sempre liberado', async () => {
    const id = ids.player ?? '';
    expect(await appAccessFor(h.db, id, 'unknown-product')).toMatchObject({
      allowed: false,
      source: 'unknown_app',
    });
    expect((await appAccessFor(h.db, id, 'gamepro-account')).allowed).toBe(true);
  });

  it('conta admin entra em produto reservado, mesmo com exceção de bloqueio; user_admin não herda isso', async () => {
    const boss = ids.boss ?? '';
    expect(await appAccessFor(h.db, boss, 'lobby')).toMatchObject({
      allowed: true,
      source: 'admin',
    });
    expect((await listAppAccess(h.db, boss)).find((p) => p.app_key === 'lobby')).toMatchObject({
      allowed: true,
      source: 'admin',
    });
    expect((await appAccessFor(h.db, ids.admin ?? '', 'lobby')).allowed).toBe(false);
    expect((await appAccessFor(h.db, boss, 'unknown-product')).allowed).toBe(false);
    const change = { userId: boss, appKey: 'lobby', reason: 'teste', actorId: boss };
    await setAppAccess(h.db, { ...change, choice: 'deny' });
    expect((await appAccessFor(h.db, boss, 'lobby')).allowed).toBe(true);
    await setAppAccess(h.db, { ...change, choice: 'default' });
  });

  it('produto desligado ou conta suspensa barram a conta admin', async () => {
    const boss = ids.boss ?? '';
    const rule = { appKey: 'lobby', defaultAccess: false, reason: 'teste', actorId: boss };
    await setProductRule(h.db, { ...rule, launchStatus: 'disabled' });
    expect(await appAccessFor(h.db, boss, 'lobby')).toMatchObject({
      allowed: false,
      source: 'global_disabled',
    });
    await setProductRule(h.db, { ...rule, launchStatus: 'reserved' });
    const off = await seedUser(h, 'suspended-admin@example.com');
    await grantRole(h.db, off, 'super_admin', null);
    expect((await appAccessFor(h.db, off, 'lobby')).allowed).toBe(true);
    await h.db.query(`update users set status = 'suspended' where id = $1`, [off]);
    expect((await appAccessFor(h.db, off, 'lobby')).allowed).toBe(false);
  });

  it('exceção exige motivo; remover a exceção volta à regra padrão; histórico guarda antes e depois', async () => {
    const id = ids.player ?? '';
    const actor = ids.boss ?? '';
    await expect(
      setAppAccess(h.db, {
        userId: id,
        appKey: 'cs2pro',
        choice: 'deny',
        reason: ' ',
        actorId: actor,
      }),
    ).rejects.toThrow('reason_required');
    await setAppAccess(h.db, {
      userId: id,
      appKey: 'cs2pro',
      choice: 'deny',
      reason: 'teste',
      actorId: actor,
    });
    expect(await appAccessFor(h.db, id, 'cs2pro')).toMatchObject({
      allowed: false,
      source: 'override',
    });
    await setAppAccess(h.db, {
      userId: id,
      appKey: 'cs2pro',
      choice: 'default',
      reason: 'fim do teste',
      actorId: actor,
    });
    expect(await appAccessFor(h.db, id, 'cs2pro')).toMatchObject({
      allowed: true,
      source: 'default',
    });
    const hist = await h.db.query<{
      previous_allowed: boolean | null;
      new_allowed: boolean | null;
    }>(
      `select previous_allowed, new_allowed from user_app_access_history
        where user_id = $1 and app_key = 'cs2pro' order by id`,
      [id],
    );
    expect(hist).toEqual([
      { previous_allowed: null, new_allowed: false },
      { previous_allowed: false, new_allowed: null },
    ]);
  });
});

describe('autorização OIDC', () => {
  it('produto bloqueado para a conta: o app recebe access_denied e nenhum code; fica auditado', async () => {
    const id = ids.blocked ?? '';
    await setAppAccess(h.db, {
      userId: id,
      appKey: 'academy',
      choice: 'deny',
      reason: 'teste de bloqueio',
      actorId: ids.boss ?? '',
    });
    const b = new Browser(h.base);
    const out = await authorizeOutcome(
      b,
      'academy-web',
      pkcePair().challenge,
      'blocked@example.com',
    );
    expect(out.searchParams.get('error')).toBe('access_denied');
    expect(out.searchParams.get('code')).toBeNull();
    const [row] = await h.db.query<{ outcome: string; target_id: string }>(
      `select outcome, target_id from audit_logs where action = 'auth.app_access' and actor_user_id = $1`,
      [id],
    );
    expect(row).toEqual({ outcome: 'denied', target_id: 'academy' });
    // O mesmo login vale para outro produto liberado (a sessão central é a mesma).
    const ok = await authorizeOutcome(b, 'cs2pro-web', pkcePair().challenge, 'blocked@example.com');
    expect(ok.searchParams.get('code')).toBeTruthy();
  });

  it('reservado só entra com exceção individual; desligado globalmente vence a exceção', async () => {
    const b = new Browser(h.base);
    let out = await authorizeOutcome(b, 'lobby-web', pkcePair().challenge, 'beta@example.com');
    expect(out.searchParams.get('error')).toBe('access_denied');
    await setAppAccess(h.db, {
      userId: ids.beta ?? '',
      appKey: 'lobby',
      choice: 'allow',
      reason: 'beta tester',
      actorId: ids.boss ?? '',
    });
    out = await authorizeOutcome(b, 'lobby-web', pkcePair().challenge, 'beta@example.com');
    expect(out.searchParams.get('code')).toBeTruthy();
    await setProductRule(h.db, {
      appKey: 'lobby',
      launchStatus: 'disabled',
      defaultAccess: false,
      reason: 'pausa',
      actorId: ids.boss ?? '',
    });
    out = await authorizeOutcome(b, 'lobby-web', pkcePair().challenge, 'beta@example.com');
    expect(out.searchParams.get('error')).toBe('access_denied');
    await setProductRule(h.db, {
      appKey: 'lobby',
      launchStatus: 'reserved',
      defaultAccess: false,
      reason: 'volta',
      actorId: ids.boss ?? '',
    });
  });

  it('conta admin recebe o code de um produto reservado sem exceção individual', async () => {
    const b = new Browser(h.base);
    const out = await authorizeOutcome(b, 'lobby-web', pkcePair().challenge, 'boss@example.com');
    expect(out.searchParams.get('code')).toBeTruthy();
  });

  it('client de produto desconhecido nunca recebe code', async () => {
    const b = new Browser(h.base);
    const out = await authorizeOutcome(b, 'ghost-web', pkcePair().challenge, 'player@example.com');
    expect(out.searchParams.get('error')).toBe('access_denied');
  });

  it('tirar o acesso derruba refresh e userinfo na hora (sem esperar o token expirar)', async () => {
    const email = 'player@example.com';
    const b = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, b, { challenge, email });
    const tok = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as { access_token: string; refresh_token: string };
    expect(tok.refresh_token).toBeTruthy();
    await setAppAccess(h.db, {
      userId: ids.player ?? '',
      appKey: 'cs2pro',
      choice: 'deny',
      reason: 'revogação',
      actorId: ids.boss ?? '',
    });
    const refresh = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: tok.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(refresh.status).toBe(400);
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant');
    const info = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${tok.access_token}` },
    });
    expect(info.status).toBe(401);
    // Com o acesso devolvido, um novo login volta a funcionar (o SSO continua aberto).
    await setAppAccess(h.db, {
      userId: ids.player ?? '',
      appKey: 'cs2pro',
      choice: 'default',
      reason: 'restaurado',
      actorId: ids.boss ?? '',
    });
    const out = await authorizeOutcome(b, 'cs2pro-web', pkcePair().challenge, email);
    expect(out.searchParams.get('code')).toBeTruthy();
  });
});

describe('Admin', () => {
  it('user_admin grava exceção pela ficha (CSRF + motivo); suporte não consegue', async () => {
    const target = await pid(ids.beta ?? '');
    const path = `/account/admin/members/${target}`;
    const admin = new Browser(h.base);
    await loginAndGetCode(h, admin, {
      challenge: pkcePair().challenge,
      email: 'admin@example.com',
    });
    const html = await (await admin.request(path)).text();
    expect(html).toContain('Acesso aos produtos');
    const csrf = await csrfOf(admin, path);
    const noReason = await admin.post(`${path}/app-access`, {
      _csrf: csrf,
      app: 'academy',
      choice: 'deny',
      reason: '',
    });
    expect(location(noReason)).toContain('err=');
    const res = await admin.post(`${path}/app-access`, {
      _csrf: csrf,
      app: 'academy',
      choice: 'deny',
      reason: 'pedido do titular',
    });
    expect(location(res)).toContain('ok=');
    expect((await appAccessFor(h.db, ids.beta ?? '', 'academy')).allowed).toBe(false);
    const badCsrf = await admin.post(`${path}/app-access`, {
      _csrf: 'x',
      app: 'academy',
      choice: 'allow',
      reason: 'sem csrf',
    });
    expect(badCsrf.status).toBe(403);

    const support = new Browser(h.base);
    await loginAndGetCode(h, support, {
      challenge: pkcePair().challenge,
      email: 'support@example.com',
    });
    const sCsrf = await csrfOf(support, path);
    const denied = await support.post(`${path}/app-access`, {
      _csrf: sCsrf,
      app: 'academy',
      choice: 'allow',
      reason: 'tentativa',
    });
    expect(denied.status).toBe(403);
    expect((await appAccessFor(h.db, ids.beta ?? '', 'academy')).allowed).toBe(false);
  });

  it('regra global: só super_admin; user_admin recebe 403', async () => {
    const admin = new Browser(h.base);
    await loginAndGetCode(h, admin, {
      challenge: pkcePair().challenge,
      email: 'admin@example.com',
    });
    expect((await admin.request('/account/admin/products')).status).toBe(403);

    const boss = new Browser(h.base);
    await loginAndGetCode(h, boss, { challenge: pkcePair().challenge, email: 'boss@example.com' });
    const page = await boss.request('/account/admin/products');
    expect(page.status).toBe(200);
    const csrf = await csrfOf(boss, '/account/admin/products');
    const res = await boss.post('/account/admin/products/community', {
      _csrf: csrf,
      status: 'enabled',
      default: 'no',
      reason: 'lançamento fechado',
    });
    expect(location(res)).toContain('ok=');
    const [row] = await h.db.query<{ launch_status: string; n: number }>(
      `select launch_status, (select count(*)::int from application_settings_history where app_key = 'community') as n
         from billing_applications where app_key = 'community'`,
    );
    expect(row).toEqual({ launch_status: 'enabled', n: 1 });
  });
});
