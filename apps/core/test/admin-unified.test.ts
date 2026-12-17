/**
 * Menu da equipe unificado no painel da conta (Cobrança e Sistema como submenus), seletor de idioma valendo
 * em todas as páginas da equipe, funções com nome legível e traduções completas dos textos do Admin.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_ROLES, grantRole } from '../src/billing/rbac.js';
import { ADMIN_TRANSLATIONS } from '../src/i18n/admin-translations.js';
import { LOCALES } from '../src/identity/users.js';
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
async function html(b: Browser, path: string): Promise<{ status: number; body: string }> {
  const res = await b.request(path);
  return { status: res.status, body: await res.text() };
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  for (const k of ['boss', 'billing', 'members', 'auditor', 'player']) {
    ids[k] = await seedUser(h, `${k}@example.com`);
  }
  await grantRole(h.db, ids.boss ?? '', 'super_admin', null);
  await grantRole(h.db, ids.billing ?? '', 'billing_support', null);
  await grantRole(h.db, ids.members ?? '', 'user_support', null);
  await grantRole(h.db, ids.auditor ?? '', 'auditor', null);
  // Dados de cobrança para as tabelas terem linhas (cliente, assinatura, fatura, evento).
  await h.db.query(
    `insert into billing_customers (stripe_customer_id, livemode, email_normalized, link_status)
     values ('cus_Unified1', false, 'cliente@example.com', 'unlinked')`,
  );
});
afterAll(async () => {
  await h?.close();
});

const BILLING_PAGES = [
  '/admin/subscriptions',
  '/admin/subscriptions/customers',
  '/admin/subscriptions/subscriptions',
  '/admin/subscriptions/catalog',
  '/admin/subscriptions/coupons',
  '/admin/subscriptions/finance',
  '/admin/subscriptions/disputes',
  '/admin/subscriptions/entitlements',
  '/admin/subscriptions/reports',
  '/admin/subscriptions/settings',
  '/admin/subscriptions/roles',
  '/admin/subscriptions/audit',
  '/admin/subscriptions/events',
  '/admin/subscriptions/reconcile',
  '/admin/subscriptions/migration',
];

describe('menu da equipe dentro do painel da conta', () => {
  it('Cobrança e Sistema abrem como submenus na mesma barra lateral (sem o menu antigo separado)', async () => {
    const b = await login('boss@example.com');
    const { status, body } = await html(b, '/admin/subscriptions/customers?lang=pt-BR');
    expect(status).toBe(200);
    expect(body).toContain('class="player-card');
    expect(body).toContain('Minha conta');
    expect(body).not.toContain('Admin · Billing');
    // Submenu Cobrança aberto (página ativa dentro dele), Sistema fechado.
    expect(body).toMatch(
      /<details class="nav-sub" open><summary class="nav-item nav-parent has-active">.*Cobrança/,
    );
    expect(body).toMatch(/<details class="nav-sub"><summary class="nav-item nav-parent">.*Sistema/);
    expect(body).toMatch(
      /class="nav-item nav-child active" href="\/admin\/subscriptions\/customers\?lang=pt-BR" aria-current="page"/,
    );
    for (const label of [
      'Painel admin',
      'Membros',
      'Funções da equipe',
      'Registro de auditoria',
      'Migração WordPress',
    ]) {
      expect(body).toContain(label);
    }
    // Nada de "Papéis" nem "Minha segurança" duplicada no menu da equipe.
    expect(body).not.toContain('Papéis');
    expect(body).not.toContain('Minha segurança');
  });

  it('cada pessoa só vê os itens que a função permite; quem não tem função não vê menu da equipe', async () => {
    const player = await html(await login('player@example.com'), '/account');
    expect(player.body).not.toContain('nav-sub');
    expect(player.body).not.toContain('/admin/subscriptions');
    expect(player.body).not.toContain('/account/admin');

    const billing = await html(await login('billing@example.com'), '/admin/subscriptions');
    expect(billing.status).toBe(200);
    expect(billing.body).toContain('/admin/subscriptions/customers');
    expect(billing.body).not.toContain('/account/admin/members');
    expect(billing.body).not.toContain('/admin/subscriptions/roles');
    expect(billing.body).not.toContain('/admin/subscriptions/audit');

    const members = await html(await login('members@example.com'), '/account/admin');
    expect(members.status).toBe(200);
    expect(members.body).toContain('/account/admin/members');
    expect(members.body).not.toContain('/admin/subscriptions');
  });

  it('tabelas com linhas: cliente da Stripe com ação de vincular num mini formulário', async () => {
    const { status, body } = await html(
      await login('boss@example.com'),
      '/admin/subscriptions/customers?lang=pt-BR',
    );
    expect(status).toBe(200);
    expect(body).toContain('cus_Unified1');
    expect(body).toContain(
      '<details class="row-act"><summary class="btn btn-ghost btn-sm">Vincular</summary>',
    );
    expect(body).toContain('sem vínculo');
  });

  it('registro de auditoria: só super_admin e auditor; abrir fica registrado', async () => {
    const boss = await login('boss@example.com');
    const page = await html(boss, '/admin/subscriptions/audit?action=auth.');
    expect(page.status).toBe(200);
    expect(page.body).toContain('auth.login');
    const auditor = await html(await login('auditor@example.com'), '/admin/subscriptions/audit');
    expect(auditor.status).toBe(200);
    const denied = await html(await login('billing@example.com'), '/admin/subscriptions/audit');
    expect(denied.status).toBe(403);
    const [row] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'admin.audit.view'`,
    );
    expect(row?.n).toBeGreaterThanOrEqual(2);
  });

  it('funções com nome legível: tabela, seleção para dar função e descrição de cada uma', async () => {
    const { body } = await html(
      await login('boss@example.com'),
      '/admin/subscriptions/roles?lang=pt-BR',
    );
    expect(body).toContain('Funções da equipe');
    expect(body).toContain('Super administrador');
    expect(body).toContain('<option value="user_support" selected>Suporte a membros</option>');
    expect(body).toContain('Gestor de membros');
    expect(body).toContain('Somente leitura de tudo');
  });
});

describe('super administrador é permanente', () => {
  const csrf = (body: string) => /name="_csrf" value="([^"]+)"/.exec(body)?.[1] ?? '';
  const active = async (email: string, role: string) => {
    const [r] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from admin_role_assignments a join user_emails e on e.user_id = a.user_id
        where e.email_normalized = $1 and a.role = $2 and a.revoked_at is null`,
      [email, role],
    );
    return r?.n ?? 0;
  };

  it('tela: super_admin aparece como protegido, sem botão de remover; outras funções têm o botão', async () => {
    const second = await seedUser(h, 'boss2@example.com');
    await grantRole(h.db, second, 'super_admin', null);
    const { body } = await html(
      await login('boss@example.com'),
      '/admin/subscriptions/roles?lang=pt-BR',
    );
    expect(body).toContain('Protegida');
    expect(body).not.toMatch(/name="role" value="super_admin"/);
    expect(body).toMatch(/name="role" value="billing_support"/);
  });

  it('ninguém remove um super_admin pela rota: nem outro super_admin, nem ele mesmo; tentativa auditada', async () => {
    const b = await login('boss@example.com');
    const token = csrf((await html(b, '/admin/subscriptions/roles')).body);
    for (const email of ['boss@example.com', 'boss2@example.com']) {
      const res = await b.request('/admin/subscriptions/roles/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
        body: new URLSearchParams({ _csrf: token, email, role: 'super_admin' }).toString(),
      });
      expect(location(res)).toContain('err=');
      expect(await active(email, 'super_admin')).toBe(1);
    }
    const [denied] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from audit_logs where action = 'admin.role.revoke' and outcome = 'denied'
          and metadata->>'reason' = 'permanent_role'`,
    );
    expect(denied?.n).toBe(2);
    // Outras funções continuam removíveis.
    const ok = await b.request('/admin/subscriptions/roles/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: h.base },
      body: new URLSearchParams({
        _csrf: token,
        email: 'auditor@example.com',
        role: 'auditor',
      }).toString(),
    });
    expect(location(ok)).toContain('ok=');
    expect(await active('auditor@example.com', 'auditor')).toBe(0);
    await grantRole(h.db, ids.auditor ?? '', 'auditor', null);
  });

  it('banco: revogar, apagar ou trocar uma atribuição de super_admin é recusado', async () => {
    const where = `role = 'super_admin' and user_id = '${ids.boss ?? ''}'`;
    await expect(
      h.db.query(`update admin_role_assignments set revoked_at = now() where ${where}`),
    ).rejects.toThrow(/permanente/);
    await expect(h.db.query(`delete from admin_role_assignments where ${where}`)).rejects.toThrow(
      /permanente/,
    );
    await expect(
      h.db.query(`update admin_role_assignments set role = 'auditor' where ${where}`),
    ).rejects.toThrow(/permanente/);
    expect(await active('boss@example.com', 'super_admin')).toBe(1);
  });
});

describe('idioma nas páginas da equipe', () => {
  it('a escolha do seletor (cookie) vale para o Admin, acima do idioma salvo no perfil', async () => {
    const b = await login('boss@example.com');
    b.jar.set('gamepro_locale', 'en');
    const admin = await html(b, '/account/admin');
    expect(admin.body).toContain('<html lang="en"');
    expect(admin.body).toContain('Command center');
    expect(admin.body).toContain('Billing');
    expect(admin.body).toContain('System');
    const billing = await html(b, '/admin/subscriptions');
    expect(billing.body).toContain('Billing overview');
    expect(billing.body).toContain('Metrics by currency');
    b.jar.set('gamepro_locale', 'fr');
    const roles = await html(b, '/admin/subscriptions/roles');
    expect(roles.body).toContain('Fonctions de l&#39;équipe');
    expect(roles.body).toContain('Super administrateur');
    b.jar.set('gamepro_locale', 'es');
    expect((await html(b, '/account/admin/members')).body).toContain('Miembros');
  });

  it('o seletor no topo leva o Admin para outro idioma (e volta para a mesma página)', async () => {
    const b = await login('boss@example.com');
    const sel = await b.request('/locale/es?next=%2Fadmin%2Fsubscriptions%2Fcatalog', {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    expect(location(sel)).toBe('/admin/subscriptions/catalog');
    const page = await html(b, '/admin/subscriptions/catalog');
    expect(page.body).toContain('Planes y accesos');
    expect(page.body).toContain('Sincronizar con Stripe');
  });

  it('todas as páginas da equipe abrem nos 5 idiomas, sem marcador de texto sobrando', async () => {
    const b = await login('boss@example.com');
    for (const locale of LOCALES) {
      for (const path of [
        ...BILLING_PAGES,
        '/account/admin',
        '/account/admin/members',
        '/account/admin/members/new',
      ]) {
        const sep = path.includes('?') ? '&' : '?';
        const { status, body } = await html(b, `${path}${sep}lang=${locale}`);
        expect(status, `${path} ${locale}`).toBe(200);
        expect(body, `${path} ${locale}`).toContain(`<html lang="${locale}"`);
        expect(body, `${path} ${locale}`).not.toMatch(/\{[a-z]+\}|undefined|\[object Object\]/);
      }
    }
  });
});

describe('traduções do Admin', () => {
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? sources(p) : p.endsWith('.ts') ? [p] : [];
    });
  }

  it('toda frase usada em a() tem en, es e fr, com as mesmas variáveis e sem caracteres de HTML', () => {
    const used = new Set<string>();
    for (const file of sources(join(__dirname, '../src'))) {
      const code = readFileSync(file, 'utf8');
      expect(code, `${file}: a() só com texto fixo`).not.toMatch(/(?<![\w.])a\(\s*`/);
      for (const m of code.matchAll(/(?<![\w.])a\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        used.add((m[1] ?? '').replace(/\\'/g, "'"));
      }
    }
    expect(used.size).toBeGreaterThan(400);
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const pt of used) {
      const tr = ADMIN_TRANSLATIONS[pt];
      expect(tr, `sem tradução: ${pt}`).toBeDefined();
      if (!tr) continue;
      expect(pt).not.toMatch(/[<>"&]/);
      for (const text of [tr.en, tr.es, tr.fr, tr['pt-PT'] ?? pt]) {
        expect(text, pt).not.toMatch(/[<>"&]/);
        expect(vars(text), pt).toEqual(vars(pt));
      }
    }
  });

  it('todas as funções têm nome e descrição nos 5 idiomas', async () => {
    const { roleInfo } = await import('../src/billing/admin-routes.js');
    for (const r of ADMIN_ROLES) {
      const info = roleInfo(r);
      expect(info.label.length).toBeGreaterThan(3);
      expect(info.label).not.toBe(r);
      expect(ADMIN_TRANSLATIONS[info.label]?.en).toBeTruthy();
      expect(ADMIN_TRANSLATIONS[info.desc]?.fr).toBeTruthy();
    }
  });
});
