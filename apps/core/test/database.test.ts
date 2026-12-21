import { describe, expect, it } from 'vitest';
import { createTestDb, createTestDbWithRuntimeRole } from './pglite.js';
import { migrate } from '../src/db/migrate.js';
import { MIGRATIONS_DIR } from './pglite.js';

describe('banco do Core', () => {
  it('toda tabela de public tem RLS (Data API do Supabase fechada)', async () => {
    const db = await createTestDb();
    const rows = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
    await db.close();
  });

  it('RLS sem policies: outra role, mesmo com SELECT concedido, não vê nenhuma linha; sem GRANT, nem lê', async () => {
    // Modelo documentado em docs/runbooks/neon-production.md: a role da aplicação é dona das tabelas (o dono
    // ignora RLS sem FORCE) e o isolamento entre usuários é feito pela aplicação. O RLS fecha o banco para
    // qualquer outra role (Data API, roles criadas por engano, credenciais vazadas de outra role).
    const db = await createTestDb();
    const [u] = await db.query<{ id: string }>('insert into users default values returning id');
    await db.query(
      `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, 'r@x.io', 'r@x.io', true)`,
      [u?.id ?? ''],
    );
    await db.exec(`create role rls_probe nologin; grant usage on schema public to rls_probe;
                   grant select on users, user_emails to rls_probe;`);
    await db.exec('set role rls_probe');
    const [seen] = await db.query<{ users: number; emails: number }>(
      'select (select count(*) from users)::int as users, (select count(*) from user_emails)::int as emails',
    );
    expect(seen).toEqual({ users: 0, emails: 0 });
    await expect(db.query('select * from credentials')).rejects.toThrow(/permission denied/);
    await expect(db.query(`insert into users default values`)).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
    const [owner] = await db.query<{ n: number }>('select count(*)::int as n from users');
    expect(owner?.n).toBe(1);
    await db.close();
  });

  it('sem FORCE RLS; a única policy é core_app_runtime, só para core_app, em toda tabela (ADR-0010)', async () => {
    const db = await createTestDbWithRuntimeRole();
    const forced = await db.query<{ relname: string }>(
      `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and c.relforcerowsecurity`,
    );
    const tables = await db.query<{ relname: string }>(
      `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        order by 1`,
    );
    const policies = await db.query<{ tablename: string; policyname: string; roles: string }>(
      `select tablename, policyname, array_to_string(roles, ',') as roles from pg_policies
        where schemaname = 'public' order by 1`,
    );
    expect(forced).toEqual([]);
    expect(policies.map((p) => p.tablename)).toEqual(tables.map((t) => t.relname));
    for (const p of policies) {
      expect(p.policyname).toBe('core_app_runtime');
      expect(p.roles).toBe('core_app');
    }
    await db.close();
  });

  it('sem a role core_app (outros ambientes) a migration 0006 não cria policy nenhuma', async () => {
    const db = await createTestDb();
    const policies = await db.query<{ policyname: string }>(
      `select policyname from pg_policies where schemaname = 'public'`,
    );
    expect(policies).toEqual([]);
    await db.close();
  });

  it('dono separado do runtime: core_app (não dona) lê e grava; outra role com SELECT vê 0 linhas', async () => {
    const db = await createTestDbWithRuntimeRole();
    const [owner] = await db.query<{ owner: string }>(
      `select pg_get_userbyid(relowner) as owner from pg_class where oid = 'public.users'::regclass`,
    );
    expect(owner?.owner).not.toBe('core_app');
    await db.exec(`create role rls_probe nologin; grant usage on schema public to rls_probe;
                   grant select on users to rls_probe;`);
    await db.exec('set role core_app');
    const [u] = await db.query<{ id: string }>('insert into users default values returning id');
    await db.query(
      `insert into audit_logs (actor_type, action, outcome) values ('system', 'probe', 'success')`,
    );
    const [seen] = await db.query<{ n: number }>('select count(*)::int as n from users');
    expect(seen?.n).toBe(1);
    await expect(db.exec('drop table audit_logs')).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(db.exec('alter table users add column x int')).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(db.exec('truncate users cascade')).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
    await db.exec('set role rls_probe');
    const [probe] = await db.query<{ n: number }>('select count(*)::int as n from users');
    expect(probe?.n).toBe(0);
    await db.exec('reset role');
    expect(u?.id).toBeTruthy();
    await db.close();
  });

  it('0007: tabela criada depois da policy de runtime também recebe core_app_runtime (ordem real do staging)', async () => {
    const db = await createTestDbWithRuntimeRole();
    // Simula a ordem do staging: tabela nova chega depois de o laço de policies já ter rodado.
    await db.exec(
      `create table late_table (id int primary key); alter table late_table enable row level security;`,
    );
    const before = await db.query(
      `select 1 from pg_policies where tablename = 'late_table' and policyname = 'core_app_runtime'`,
    );
    expect(before).toEqual([]);
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    await db.exec(
      await readFile(join(MIGRATIONS_DIR, '0007_runtime_policies_billing.sql'), 'utf8'),
    );
    const after = await db.query<{ roles: string }>(
      `select array_to_string(roles, ',') as roles from pg_policies
        where tablename = 'late_table' and policyname = 'core_app_runtime'`,
    );
    expect(after).toEqual([{ roles: 'core_app' }]);
    // E a role de runtime grava nas tabelas de billing novas.
    await db.exec(`grant select, insert, update, delete on late_table to core_app`);
    await db.exec('set role core_app');
    await db.query(`update billing_settings set value = '0' where key = 'trial_days'`);
    const [s] = await db.query<{ n: number }>('select count(*)::int as n from billing_settings');
    // trial_days, checkout_open e payment_mode (0029).
    expect(s?.n).toBe(3);
    await db.exec('reset role');
    await db.close();
  });

  it('migrations são idempotentes', async () => {
    const db = await createTestDb();
    expect(await migrate(db, MIGRATIONS_DIR)).toEqual([]);
    await db.close();
  });

  it('impede dois e-mails iguais com caixa diferente e conta sem e-mail primário duplicado', async () => {
    const db = await createTestDb();
    const [u] = await db.query<{ id: string }>('insert into users default values returning id');
    await db.query(
      `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, 'A@x.io', 'a@x.io', true)`,
      [u?.id ?? ''],
    );
    await expect(
      db.query(
        `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, 'a@x.io', 'a@x.io', false)`,
        [u?.id ?? ''],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into user_emails (user_id, email, email_normalized, is_primary) values ($1, 'b@x.io', 'b@x.io', true)`,
        [u?.id ?? ''],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into user_emails (user_id, email, email_normalized) values ($1, 'C@x.io', 'C@x.io')`,
        [u?.id ?? ''],
      ),
    ).rejects.toThrow();
    await db.close();
  });

  it('client confidencial exige segredo e público não pode ter segredo', async () => {
    const db = await createTestDb();
    await expect(
      db.query(
        `insert into oauth_clients (client_id, application_key, name, client_type, redirect_uris)
         values ('abc', 'app', 'App', 'confidential', '{https://a.io/cb}')`,
      ),
    ).rejects.toThrow();
    await expect(
      db.query(
        `insert into oauth_clients (client_id, application_key, name, client_type, redirect_uris, secret_ciphertext)
         values ('abd', 'app', 'App', 'public', '{https://a.io/cb}', 'v1.x.y.z')`,
      ),
    ).rejects.toThrow();
    await db.close();
  });
});
