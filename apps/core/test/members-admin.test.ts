/** Administração de membros (/account/admin) e área interna com visual de HUD. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grantRole } from '../src/billing/rbac.js';
import { audit } from '../src/lib/audit.js';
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
async function csrfOf(b: Browser, path: string): Promise<string> {
  const html = await (await b.request(path)).text();
  const m = /name="_csrf" value="([^"]+)"/.exec(html);
  if (!m?.[1]) throw new Error(`sem csrf em ${path}`);
  return m[1];
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  for (const k of ['admin', 'support', 'boss', 'player', 'other', 'staff']) {
    ids[k] = await seedUser(h, `${k}@example.com`);
  }
  await grantRole(h.db, ids.admin ?? '', 'user_admin', null);
  await grantRole(h.db, ids.support ?? '', 'user_support', null);
  await grantRole(h.db, ids.boss ?? '', 'super_admin', null);
  await grantRole(h.db, ids.staff ?? '', 'billing_support', null);
  await h.db.query(`update user_profiles set country = 'BR' where user_id = $1`, [
    ids.player ?? '',
  ]);
});
afterAll(async () => {
  await h?.close();
});

describe('rastro de IP', () => {
  it('cadastro grava o IP de cadastro; cada login atualiza o último IP (login com MFA pendente não conta)', async () => {
    const id = ids.other ?? '';
    await audit(h.db, {
      actorUserId: id,
      actorType: 'user',
      action: 'auth.register',
      outcome: 'success',
      ip: '177.70.0.1',
    });
    await audit(h.db, {
      actorUserId: id,
      actorType: 'user',
      action: 'auth.login',
      outcome: 'success',
      ip: '2.80.0.1',
      metadata: { mfa_required: true },
    });
    let [u] = await h.db.query<{ signup_ip: string; last_ip: string }>(
      'select host(signup_ip) as signup_ip, host(last_ip) as last_ip from users where id = $1',
      [id],
    );
    expect(u).toEqual({ signup_ip: '177.70.0.1', last_ip: '177.70.0.1' });
    await audit(h.db, {
      actorUserId: id,
      actorType: 'user',
      action: 'auth.mfa_verify',
      outcome: 'success',
      ip: '2.80.0.1',
    });
    await audit(h.db, {
      actorUserId: id,
      actorType: 'user',
      action: 'auth.login',
      outcome: 'failure',
      ip: '9.9.9.9',
    });
    [u] = await h.db.query(
      'select host(signup_ip) as signup_ip, host(last_ip) as last_ip from users where id = $1',
      [id],
    );
    expect(u).toEqual({ signup_ip: '177.70.0.1', last_ip: '2.80.0.1' });
  });
});

describe('acesso à administração de membros', () => {
  it('membro comum: 403 e nenhum atalho de admin na barra lateral; vê o cartão do jogador com o ID', async () => {
    const b = await login('player@example.com');
    expect((await b.request('/account/admin')).status).toBe(403);
    expect((await b.request('/account/admin/members')).status).toBe(403);
    const html = await (await b.request('/account?lang=pt-BR')).text();
    expect(html).not.toContain('/account/admin/members');
    expect(html).toContain('class="player-card');
    expect(html).toContain(`data-copy="${await pid(ids.player ?? '')}"`);
    expect(html).toContain('<body class="app">');
    // País: formulário em coluna (campo largo + botão), com a busca de bandeiras.
    expect(html).toContain('class="country-form"');
    expect(html).toContain('data-flag-select');
  });

  it('papel só de cobrança não entra em membros', async () => {
    const b = await login('staff@example.com');
    expect((await b.request('/account/admin/members')).status).toBe(403);
  });

  it('user_admin: painel, lista com IPs, busca por IP e por ID, atalhos na barra lateral', async () => {
    const b = await login('admin@example.com');
    const dash = await b.request('/account/admin');
    expect(dash.status).toBe(200);
    const dashHtml = await dash.text();
    expect(dashHtml).toContain('Centro de comando');
    expect(dashHtml).toContain('href="/account/admin/members?lang=pt-BR"');
    const list = await (await b.request('/account/admin/members')).text();
    expect(list).toContain('other@example.com');
    expect(list).toContain('177.70.0.1');
    const byIp = await (await b.request('/account/admin/members?q=2.80.0.1')).text();
    expect(byIp).toContain('other@example.com');
    expect(byIp).not.toContain('player@example.com');
    const p = await pid(ids.player ?? '');
    const byId = await (await b.request(`/account/admin/members?q=${p}`)).text();
    expect(byId).toContain('player@example.com');
    expect(byId).toContain('1 encontrado(s)');
  });

  it('user_support: vê a lista mas não vê IPs, não bloqueia; pode anotar', async () => {
    const b = await login('support@example.com');
    const list = await (await b.request('/account/admin/members')).text();
    expect(list).toContain('other@example.com');
    expect(list).not.toContain('177.70.0.1');
    const p = await pid(ids.other ?? '');
    const detail = await (await b.request(`/account/admin/members/${p}`)).text();
    expect(detail).not.toContain('Bloquear conta');
    expect(detail).not.toContain('177.70.0.1');
    const csrf = await csrfOf(b, `/account/admin/members/${p}`);
    expect(
      (await b.post(`/account/admin/members/${p}/block`, { _csrf: csrf, reason: 'x' })).status,
    ).toBe(403);
    const note = await b.post(`/account/admin/members/${p}/note`, {
      _csrf: csrf,
      note: 'Pediu ajuda no Discord',
    });
    expect(location(note)).toContain('ok=');
    const [n] = await h.db.query<{ body: string }>(
      'select body from admin_user_notes where user_id = $1',
      [ids.other ?? ''],
    );
    expect(n?.body).toBe('Pediu ajuda no Discord');
  });
});

describe('ações sobre membros', () => {
  it('bloquear exige CSRF e motivo, encerra sessões na hora e impede login; desbloquear devolve o acesso', async () => {
    const victim = await login('player@example.com'); // cria sessão SSO do alvo
    const sessions = async () =>
      (
        await h.db.query<{ n: number }>(
          `select count(*)::int as n from oidc_payloads where model = 'Session' and payload->>'accountId' = $1`,
          [ids.player ?? ''],
        )
      )[0]?.n ?? 0;
    expect(await sessions()).toBeGreaterThan(0);
    const b = await login('admin@example.com');
    const p = await pid(ids.player ?? '');
    expect((await b.post(`/account/admin/members/${p}/block`, { reason: 'abuso' })).status).toBe(
      403,
    );
    const csrf = await csrfOf(b, `/account/admin/members/${p}`);
    const cross = await b.request(`/account/admin/members/${p}/block`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://evil.example',
      },
      body: new URLSearchParams({ _csrf: csrf, reason: 'abuso' }).toString(),
    });
    expect(cross.status).toBe(403);
    expect(
      location(await b.post(`/account/admin/members/${p}/block`, { _csrf: csrf, reason: '' })),
    ).toContain('err=');
    const ok = await b.post(`/account/admin/members/${p}/block`, {
      _csrf: csrf,
      reason: 'abuso no chat',
    });
    expect(location(ok)).toContain('ok=');
    const [u] = await h.db.query<{ status: string; block_reason: string; blocked_by: string }>(
      'select status, block_reason, blocked_by from users where id = $1',
      [ids.player ?? ''],
    );
    expect(u).toEqual({
      status: 'suspended',
      block_reason: 'abuso no chat',
      blocked_by: ids.admin,
    });
    expect(await sessions()).toBe(0);
    // A sessão antiga do membro não abre mais o painel.
    expect((await victim.request('/account')).status).toBe(303);
    const detail = await (await b.request(`/account/admin/members/${p}`)).text();
    expect(detail).toContain('Conta bloqueada');
    expect(detail).toContain('abuso no chat');
    const un = await b.post(`/account/admin/members/${p}/unblock`, { _csrf: csrf });
    expect(location(un)).toContain('ok=');
    const [after] = await h.db.query<{ status: string }>('select status from users where id = $1', [
      ids.player ?? '',
    ]);
    expect(after?.status).toBe('active');
    const [a] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action in ('admin.member.block','admin.member.unblock') and target_id = $1 and outcome = 'success'`,
      [ids.player ?? ''],
    );
    expect(a?.n).toBe(2);
  });

  it('ninguém age na própria conta; user_admin não age sobre a equipe; super_admin sim', async () => {
    const b = await login('admin@example.com');
    const me = await pid(ids.admin ?? '');
    const csrf = await csrfOf(b, `/account/admin/members/${me}`);
    expect(
      location(await b.post(`/account/admin/members/${me}/revoke-sessions`, { _csrf: csrf })),
    ).toContain('err=');
    const staff = await pid(ids.staff ?? '');
    expect(
      location(
        await b.post(`/account/admin/members/${staff}/block`, { _csrf: csrf, reason: 'teste' }),
      ),
    ).toContain('err=');
    const boss = await login('boss@example.com');
    const bossCsrf = await csrfOf(boss, `/account/admin/members/${staff}`);
    expect(
      location(
        await boss.post(`/account/admin/members/${staff}/revoke-sessions`, { _csrf: bossCsrf }),
      ),
    ).toContain('ok=');
  });

  it('criar membro envia convite (link para criar a senha) e recusa e-mail repetido', async () => {
    const b = await login('admin@example.com');
    const csrf = await csrfOf(b, '/account/admin/members/new');
    const res = await b.post('/account/admin/members', {
      _csrf: csrf,
      displayName: 'Novo Jogador',
      email: 'novo@example.com',
      locale: 'es',
      country: 'MX',
      invite: '1',
    });
    expect(location(res)).toMatch(/^\/account\/admin\/members\/[A-Za-z0-9]{6}\?ok=/);
    const [u] = await h.db.query<{ preferred_locale: string; country: string }>(
      `select p.preferred_locale, p.country from user_profiles p join user_emails e on e.user_id = p.user_id
        where e.email_normalized = 'novo@example.com'`,
    );
    expect(u).toEqual({ preferred_locale: 'es', country: 'MX' });
    const [mail] = await h.db.query<{ template: string; subject: string }>(
      `select template, subject from email_outbox where to_address = 'novo@example.com'`,
    );
    expect(mail).toEqual({
      template: 'account_invite',
      subject: 'Tu cuenta GamePro ID está lista',
    });
    const dup = await b.post('/account/admin/members', {
      _csrf: csrf,
      displayName: 'X',
      email: 'NOVO@example.com',
      locale: 'pt-BR',
    });
    expect(dup.status).toBe(409);
  });

  it('desligar MFA avisa a pessoa; marcar e-mail verificado; editar perfil', async () => {
    await h.db.query('update users set mfa_email_enabled = true where id = $1', [ids.other ?? '']);
    const b = await login('admin@example.com');
    const p = await pid(ids.other ?? '');
    const csrf = await csrfOf(b, `/account/admin/members/${p}`);
    expect(
      location(await b.post(`/account/admin/members/${p}/disable-mfa`, { _csrf: csrf })),
    ).toContain('ok=');
    const [m] = await h.db.query<{ mfa_email_enabled: boolean }>(
      'select mfa_email_enabled from users where id = $1',
      [ids.other ?? ''],
    );
    expect(m?.mfa_email_enabled).toBe(false);
    const [mail] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from email_outbox where to_address = 'other@example.com' and template = 'mfa_disabled'`,
    );
    expect(mail?.n).toBe(1);
    expect(
      location(await b.post(`/account/admin/members/${p}/verify-email`, { _csrf: csrf })),
    ).toContain('ok=');
    expect(
      location(
        await b.post(`/account/admin/members/${p}/update`, {
          _csrf: csrf,
          displayName: 'Outro Nome',
          locale: 'fr',
          country: 'FR',
        }),
      ),
    ).toContain('ok=');
    const [prof] = await h.db.query<{
      display_name: string;
      preferred_locale: string;
      country: string;
    }>('select display_name, preferred_locale, country from user_profiles where user_id = $1', [
      ids.other ?? '',
    ]);
    expect(prof).toEqual({ display_name: 'Outro Nome', preferred_locale: 'fr', country: 'FR' });
  });

  it('CSV com IPs para user_admin, sem IPs para suporte; exportação e consulta à ficha ficam auditadas', async () => {
    const admin = await login('admin@example.com');
    const csv = await (await admin.request('/account/admin/members.csv')).text();
    expect(csv.split('\n')[0]).toContain('ip_cadastro');
    expect(csv).toContain('177.70.0.1');
    const support = await login('support@example.com');
    const csv2 = await (await support.request('/account/admin/members.csv')).text();
    expect(csv2.split('\n')[0]).not.toContain('ip_cadastro');
    expect(csv2).not.toContain('177.70.0.1');
    const [a] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action in ('admin.member.export','admin.member.view')`,
    );
    expect(a?.n).toBeGreaterThanOrEqual(4);
  });
});
