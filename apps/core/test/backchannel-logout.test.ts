/** Logout global com OpenID Connect Back-Channel Logout 1.0 (ADR-0012). */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantRole } from '../src/billing/rbac.js';
import { createClient } from '../src/identity/clients.js';
import { globalLogout } from '../src/identity/global-logout.js';
import {
  Browser,
  REDIRECT,
  authorizeUrl,
  location,
  loginAndGetCode,
  pkcePair,
  seedUser,
  startHarness,
  tokenRequest,
  type Harness,
} from './harness.js';

let h: Harness;
let receiver: Server;
let receiverUrl = '';
const received: string[] = [];
let failNext = false;
const ids: Record<string, string> = {};

/** Segundo produto pela sessão SSO já aberta: segue os redirects até o code. */
async function ssoCode(b: Browser, clientId: string, challenge: string): Promise<string> {
  let res = await b.request(authorizeUrl({ client_id: clientId, code_challenge: challenge }));
  let loc = location(res);
  for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) {
    res = await b.request(loc);
    loc = location(res);
  }
  const code = new URL(loc).searchParams.get('code');
  if (!code) throw new Error(`sem code: ${loc}`);
  return code;
}

async function secondProduct(b: Browser, clientId: string) {
  const { verifier, challenge } = pkcePair();
  const code = await ssoCode(b, clientId, challenge);
  await tokenRequest(h, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    client_id: clientId,
    code_verifier: verifier,
  });
}

async function login(email: string, clientId: string) {
  const b = new Browser(h.base);
  const { verifier, challenge } = pkcePair();
  const { code } = await loginAndGetCode(h, b, { challenge, email, clientId });
  const tok = (await (
    await tokenRequest(h, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    })
  ).json()) as { refresh_token: string; id_token: string };
  return { b, tok };
}

beforeAll(async () => {
  receiver = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      const token = new URLSearchParams(body).get('logout_token');
      if (token) received.push(token);
      res.statusCode = failNext ? 500 : 200;
      failNext = false;
      res.end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', () => r()));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/backchannel`;
  h = await startHarness({ loginRateLimit: 1000 });
  for (const [clientId, app] of [
    ['cs2pro-web', 'cs2pro'],
    ['academy-web', 'academy'],
  ] as const) {
    await createClient(
      h.db,
      h.box,
      {
        clientId,
        applicationKey: app,
        name: clientId,
        type: 'public',
        redirectUris: [REDIRECT],
        backchannelLogoutUri: receiverUrl,
      },
      { allowLoopback: true },
    );
  }
  ids.player = await seedUser(h, 'player@example.com');
  ids.boss = await seedUser(h, 'boss@example.com');
  await grantRole(h.db, ids.boss, 'super_admin', null);
});
afterAll(async () => {
  await h?.close();
  await new Promise<void>((r) => receiver.close(() => r()));
});

describe('back-channel logout', () => {
  it('discovery anuncia back-channel logout com sid', async () => {
    const meta = (await (
      await fetch(`${h.base}/.well-known/openid-configuration`)
    ).json()) as Record<string, unknown>;
    expect(meta.backchannel_logout_supported).toBe(true);
    expect(meta.backchannel_logout_session_supported).toBe(true);
  });

  it('logout global avisa cada produto com um logout_token assinado, com sid e sem nonce', async () => {
    received.length = 0;
    const a = await login('player@example.com', 'cs2pro-web');
    // Segundo produto pela mesma sessão central (SSO).
    await secondProduct(a.b, 'academy-web');
    const r = await globalLogout(h.core.provider, h.db, ids.player ?? '');
    expect(r.notified).toBe(2);
    expect(r.failed).toBe(0);
    expect(received).toHaveLength(2);
    const jwks = createRemoteJWKSet(new URL(`${h.base}/oauth/jwks`));
    const audiences = new Set<string>();
    for (const t of received) {
      const { payload, protectedHeader } = await jwtVerify(t, jwks, { issuer: h.base });
      expect(protectedHeader.typ).toBe('logout+jwt');
      expect(payload.sub).toBe(ids.player);
      expect(payload.sid).toBeTruthy();
      expect(payload.nonce).toBeUndefined();
      expect(payload.events).toEqual({ 'http://schemas.openid.net/event/backchannel-logout': {} });
      audiences.add(String(payload.aud));
    }
    expect(audiences).toEqual(new Set(['cs2pro-web', 'academy-web']));
    // Tudo encerrado no Core: o refresh do produto não funciona mais.
    const refresh = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: a.tok.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(refresh.status).toBe(400);
  });

  it('falha de um produto não impede o aviso aos outros e fica auditada', async () => {
    received.length = 0;
    await login('player@example.com', 'cs2pro-web');
    failNext = true;
    const r = await globalLogout(h.core.provider, h.db, ids.player ?? '');
    expect(r).toMatchObject({ notified: 0, failed: 1 });
    const [row] = await h.db.query<{ outcome: string }>(
      `select outcome from audit_logs where action = 'auth.backchannel_logout' order by id desc limit 1`,
    );
    expect(row?.outcome).toBe('failure');
  });

  it('tirar o acesso a um produto avisa só aquele produto; a sessão central continua', async () => {
    received.length = 0;
    const a = await login('player@example.com', 'cs2pro-web');
    await secondProduct(a.b, 'academy-web');
    const boss = new Browser(h.base);
    await loginAndGetCode(h, boss, { challenge: pkcePair().challenge, email: 'boss@example.com' });
    const [u] = await h.db.query<{ public_id: string }>(
      'select public_id from users where id = $1',
      [ids.player ?? ''],
    );
    const path = `/account/admin/members/${u?.public_id ?? ''}`;
    const html = await (await boss.request(path)).text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
    received.length = 0;
    await boss.post(`${path}/app-access`, {
      _csrf: csrf,
      app: 'academy',
      choice: 'deny',
      reason: 'teste',
    });
    expect(received).toHaveLength(1);
    const { payload } = await jwtVerify(
      received[0] ?? '',
      createRemoteJWKSet(new URL(`${h.base}/oauth/jwks`)),
      { issuer: h.base, audience: 'academy-web' },
    );
    expect(payload.sub).toBe(ids.player);
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from oidc_payloads where model = 'Session' and payload->>'accountId' = $1`,
      [ids.player ?? ''],
    );
    expect(n?.n).toBeGreaterThan(0);
  });
});

describe('saída iniciada por um produto (/oauth/logout)', () => {
  it('avisa todos os produtos da sessão e registra cada aviso na auditoria', async () => {
    const email = 'rp-logout@example.com';
    await seedUser(h, email);
    const { b } = await login(email, 'cs2pro-web');
    await secondProduct(b, 'academy-web');
    const before = received.length;
    const page = await (await b.request('/oauth/logout?client_id=cs2pro-web')).text();
    const xsrf = /name="xsrf" value="([^"]+)"/.exec(page)?.[1] ?? '';
    expect(xsrf).not.toBe('');
    const res = await b.request('/oauth/logout/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
      body: new URLSearchParams({ xsrf, logout: 'yes' }).toString(),
    });
    expect([200, 302, 303]).toContain(res.status);
    await new Promise((r) => setTimeout(r, 100));
    expect(received.length - before).toBe(2);
    const rows = await h.db.query<{
      outcome: string;
      metadata: { source: string; client_id: string };
    }>(
      `select outcome, metadata from audit_logs
        where action = 'auth.backchannel_logout' and metadata->>'source' = 'rp_logout'
        order by id desc limit 2`,
    );
    expect(rows.map((r) => r.metadata.client_id).sort()).toEqual(['academy-web', 'cs2pro-web']);
    expect(rows.every((r) => r.outcome === 'success')).toBe(true);
  });
});
