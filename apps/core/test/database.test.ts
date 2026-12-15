import { describe, expect, it } from 'vitest';
import { createTestDb } from './pglite.js';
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
