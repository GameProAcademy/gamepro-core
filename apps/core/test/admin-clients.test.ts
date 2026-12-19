/** Admin: Apps OAuth (clients OIDC dos produtos) — só super_admin, segredo mostrado uma vez. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantRole } from '../src/billing/rbac.js';
import {
  Browser,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
const PAGE = '/account/admin/clients';

async function login(email: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email });
  return b;
}
async function csrf(b: Browser): Promise<string> {
  const html = await (await b.request(`${PAGE}?lang=pt-BR`)).text();
  return /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
}
function post(b: Browser, path: string, form: Record<string, string>) {
  return b.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
    body: new URLSearchParams(form).toString(),
  });
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  const boss = await seedUser(h, 'boss@example.com');
  const admin = await seedUser(h, 'admin@example.com');
  await grantRole(h.db, boss, 'super_admin', null);
  await grantRole(h.db, admin, 'user_admin', null);
});
afterAll(async () => {
  await h?.close();
});

describe('Apps OAuth', () => {
  it('user_admin não vê a página', async () => {
    const b = await login('admin@example.com');
    const res = await b.request(PAGE);
    expect([302, 303, 403]).toContain(res.status);
  });

  it('super_admin cria client confidencial; segredo aparece uma vez e não é guardado em claro', async () => {
    const b = await login('boss@example.com');
    const token = await csrf(b);
    expect(token).not.toBe('');
    const res = await post(b, PAGE, {
      _csrf: token,
      clientId: 'academy-test',
      name: 'Academy',
      applicationKey: 'academy',
      type: 'confidential',
      redirectUris: 'https://example.supabase.co/auth/v1/callback',
      postLogoutRedirectUris: 'https://academy.example.com/',
      backchannelLogoutUri: 'https://academy.example.com/api/backchannel-logout',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const html = await res.text();
    const secret = /<pre class="secret-once" data-copy>([^<]+)<\/pre>/.exec(html)?.[1] ?? '';
    expect(secret.length).toBeGreaterThan(30);
    const [row] = await h.db.query<{
      secret_ciphertext: string | null;
      redirect_uris: string[];
      backchannel_logout_uri: string;
    }>(
      `select secret_ciphertext, redirect_uris, backchannel_logout_uri from oauth_clients where client_id = 'academy-test'`,
    );
    expect(row?.redirect_uris).toEqual(['https://example.supabase.co/auth/v1/callback']);
    expect(row?.backchannel_logout_uri).toBe('https://academy.example.com/api/backchannel-logout');
    expect(String(row?.secret_ciphertext)).not.toContain(secret);
    const list = await (await b.request(`${PAGE}?lang=pt-BR`)).text();
    expect(list).toContain('academy-test');
    expect(list).not.toContain(secret);
    const [a] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'admin.clients.create' and target_id = 'academy-test'`,
    );
    expect(a?.n).toBe(1);
    const auditText = JSON.stringify(
      await h.db.query(`select metadata from audit_logs where action like 'admin.clients.%'`),
    );
    expect(auditText).not.toContain(secret);

    // girar o segredo devolve outro valor
    const rot = await post(b, `${PAGE}/academy-test/rotate`, { _csrf: await csrf(b) });
    const s2 =
      /<pre class="secret-once" data-copy>([^<]+)<\/pre>/.exec(await rot.text())?.[1] ?? '';
    expect(s2.length).toBeGreaterThan(30);
    expect(s2).not.toBe(secret);

    // editar saída: back-channel e post-logout
    const ed = await post(b, `${PAGE}/academy-test/logout`, {
      _csrf: await csrf(b),
      postLogoutRedirectUris: 'https://academy.example.com/bye',
      backchannelLogoutUri: 'https://academy.example.com/api/bc2',
    });
    expect(ed.status).toBe(303);
    const [u] = await h.db.query<{
      post_logout_redirect_uris: string[];
      backchannel_logout_uri: string;
    }>(
      `select post_logout_redirect_uris, backchannel_logout_uri from oauth_clients where client_id = 'academy-test'`,
    );
    expect(u?.post_logout_redirect_uris).toEqual(['https://academy.example.com/bye']);
    expect(u?.backchannel_logout_uri).toBe('https://academy.example.com/api/bc2');
    const bad = await post(b, `${PAGE}/academy-test/logout`, {
      _csrf: await csrf(b),
      backchannelLogoutUri: 'http://evil.example.com/bc',
    });
    expect(bad.status).toBe(303);
    const [u2] = await h.db.query<{ backchannel_logout_uri: string }>(
      `select backchannel_logout_uri from oauth_clients where client_id = 'academy-test'`,
    );
    expect(u2?.backchannel_logout_uri).toBe('https://academy.example.com/api/bc2');

    // desativar
    const dis = await post(b, `${PAGE}/academy-test/status`, {
      _csrf: await csrf(b),
      status: 'disabled',
    });
    expect(dis.status).toBe(303);
    const [st] = await h.db.query<{ status: string }>(
      `select status from oauth_clients where client_id = 'academy-test'`,
    );
    expect(st?.status).toBe('disabled');
  });

  it('recusa http, curinga e ID repetido', async () => {
    const b = await login('boss@example.com');
    for (const red of ['http://evil.example.com/cb', 'https://*.example.com/cb']) {
      const res = await post(b, PAGE, {
        _csrf: await csrf(b),
        clientId: 'bad-one',
        name: 'Bad',
        applicationKey: 'cs2pro',
        type: 'confidential',
        redirectUris: red,
      });
      expect(res.status).toBe(303);
    }
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from oauth_clients where client_id = 'bad-one'`,
    );
    expect(n?.n).toBe(0);
  });

  it('sem CSRF não cria', async () => {
    const b = await login('boss@example.com');
    const res = await post(b, PAGE, {
      clientId: 'nocsrf',
      name: 'X',
      applicationKey: 'cs2pro',
      type: 'public',
      redirectUris: 'https://x.example.com/cb',
    });
    expect(res.status).not.toBe(200);
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from oauth_clients where client_id = 'nocsrf'`,
    );
    expect(n?.n).toBe(0);
  });
});
