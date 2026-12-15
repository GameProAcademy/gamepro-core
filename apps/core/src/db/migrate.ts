import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.js';

/** Arquivos de migration esperados pelo build (ordenados). */
export async function migrationFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
}

/** Migrations do build que o banco ainda não tem. Banco sem `schema_migrations` → todas. */
export async function pendingMigrations(db: Db, expected: string[]): Promise<string[]> {
  const [exists] = await db.query<{ ok: boolean }>(
    `select to_regclass('public.schema_migrations') is not null as ok`,
  );
  if (!exists?.ok) return expected;
  const applied = new Set(
    (await db.query<{ version: string }>('select version from schema_migrations')).map(
      (r) => r.version,
    ),
  );
  return expected.filter((f) => !applied.has(f));
}

/** Aplica, em ordem e uma única vez, os arquivos NNNN_nome.sql do diretório. Nunca reverte. */
export async function migrate(db: Db, dir: string): Promise<string[]> {
  await db.exec(
    `create table if not exists schema_migrations (
       version text primary key,
       applied_at timestamptz not null default now()
     )`,
  );
  const files = await migrationFiles(dir);
  const applied = new Set(
    (await db.query<{ version: string }>('select version from schema_migrations')).map(
      (r) => r.version,
    ),
  );
  const done: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('insert into schema_migrations (version) values ($1)', [file]);
    });
    done.push(file);
  }
  return done;
}
