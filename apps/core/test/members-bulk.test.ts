/** Membros: ações em massa, filtros de país e idioma, coluna de verificação removida. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantRole } from '../src/billing/rbac.js';
import { appAccessFor } from '../src/identity/app-access.js';
import {
  Browser,
  location,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
const ids: Record<string, string> = {};
const LIST = '/account/admin/members';

async function login(email: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email });
  return b;
}
async function pid(id: string): Promise<string> {
  const [u] = await h.db.query<{ public_id: string }>('select public_id from users where id = $1', [
    id,
  ]);
  return u?.public_id ?? '';
}
async function csrf(b: Browser): Promise<string> {
  const html = await (await b.request(LIST)).text();
  return /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? '';
}
function okOf(res: Response): string {
  return new URL(location(res), 'http://x').searchParams.get('ok') ?? '';
}
function bulk(b: Browser, form: Record<string, string>, picks: string[]) {
  const body = new URLSearchParams(form);
  for (const p of picks) body.append('ids', p);
  return b.request(`${LIST}/bulk`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
    body: body.toString(),
  });
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  for (const k of ['admin', 'support', 'boss', 'p1', 'p2', 'p3', 'staff']) {
    ids[k] = await seedUser(h, `${k}@example.com`);
  }
  await grantRole(h.db, ids.admin ?? '', 'user_admin', null);
  await grantRole(h.db, ids.support ?? '', 'user_support', null);
  await grantRole(h.db, ids.boss ?? '', 'super_admin', null);
  await grantRole(h.db, ids.staff ?? '', 'billing_support', null);
  await h.db.query(
    `update user_profiles set country = 'PT', preferred_locale = 'pt-PT' where user_id = $1`,
    [ids.p1 ?? ''],
  );
  await h.db.query(
    `update user_profiles set country = 'FR', preferred_locale = 'fr' where user_id = $1`,
    [ids.p2 ?? ''],
  );
});
afterAll(async () => {
  await h?.close();
});

describe('lista', () => {
  it('filtra por país e idioma; não tem mais a coluna Verificação; tem caixas de seleção', async () => {
    const b = await login('admin@example.com');
    const all = await (await b.request(`${LIST}?lang=pt-BR`)).text();
    expect(all).not.toContain('>Verificação<');
    expect(all).toContain('data-select-all="ids"');
    expect(all).toContain('Ações em massa');
    const pt = await (await b.request(`${LIST}?country=PT&lang=pt-BR`)).text();
    expect(pt).toContain('p1@example.com');
    expect(pt).not.toContain('p2@example.com');
    const fr = await (await b.request(`${LIST}?locale=fr&lang=pt-BR`)).text();
    expect(fr).toContain('p2@example.com');
    expect(fr).not.toContain('p1@example.com');
  });

  it('suporte vê a lista sem ações em massa', async () => {
    const b = await login('support@example.com');
    const html = await (await b.request(`${LIST}?lang=pt-BR`)).text();
    expect(html).not.toContain('Ações em massa');
    expect(html).not.toContain('name="ids"');
  });
});

describe('ações em massa', () => {
  it('produto para vários de uma vez, com motivo; equipe e a própria conta ficam de fora', async () => {
    const b = await login('admin@example.com');
    const token = await csrf(b);
    const picks = await Promise.all(['p1', 'p2', 'staff', 'admin'].map((k) => pid(ids[k] ?? '')));
    const res = await bulk(
      b,
      { _csrf: token, action: 'app-deny', app: 'academy', reason: 'teste em massa' },
      picks,
    );
    expect(okOf(res)).toContain('2 membro(s) alterado(s); 2 sem mudança');
    expect((await appAccessFor(h.db, ids.p1 ?? '', 'academy')).allowed).toBe(false);
    expect((await appAccessFor(h.db, ids.p2 ?? '', 'academy')).allowed).toBe(false);
    expect((await appAccessFor(h.db, ids.staff ?? '', 'academy')).allowed).toBe(true);
    expect((await appAccessFor(h.db, ids.admin ?? '', 'academy')).allowed).toBe(true);
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'admin.member.app-access' and metadata->>'bulk' = 'true'`,
    );
    expect(n?.n).toBe(2);
  });

  it('bloquear e desbloquear em massa; sem motivo ou sem seleção não faz nada', async () => {
    const b = await login('admin@example.com');
    const token = await csrf(b);
    const p3 = await pid(ids.p3 ?? '');
    const noReason = await bulk(b, { _csrf: token, action: 'block', reason: '' }, [p3]);
    expect(location(noReason)).toContain('err=');
    const none = await bulk(b, { _csrf: token, action: 'block', reason: 'x' }, []);
    expect(location(none)).toContain('err=');
    await bulk(b, { _csrf: token, action: 'block', reason: 'abuso' }, [p3]);
    let [u] = await h.db.query<{ status: string }>('select status from users where id = $1', [
      ids.p3 ?? '',
    ]);
    expect(u?.status).toBe('suspended');
    await bulk(b, { _csrf: token, action: 'unblock', reason: 'resolvido' }, [p3]);
    [u] = await h.db.query<{ status: string }>('select status from users where id = $1', [
      ids.p3 ?? '',
    ]);
    expect(u?.status).toBe('active');
  });

  it('sem CSRF ou sem permissão: recusado', async () => {
    const admin = await login('admin@example.com');
    const p3 = await pid(ids.p3 ?? '');
    const bad = await bulk(admin, { _csrf: 'x', action: 'block', reason: 'r' }, [p3]);
    expect(bad.status).toBe(403);
    const support = await login('support@example.com');
    const token = await csrf(support);
    const denied = await bulk(support, { _csrf: token, action: 'block', reason: 'r' }, [p3]);
    expect(denied.status).toBe(403);
  });

  it('super_admin altera membros da equipe em massa', async () => {
    const b = await login('boss@example.com');
    const token = await csrf(b);
    const staff = await pid(ids.staff ?? '');
    const res = await bulk(
      b,
      { _csrf: token, action: 'app-deny', app: 'cs2pro', reason: 'teste' },
      [staff],
    );
    expect(okOf(res)).toContain('1 membro(s) alterado(s)');
    expect((await appAccessFor(h.db, ids.staff ?? '', 'cs2pro')).allowed).toBe(false);
  });
});
