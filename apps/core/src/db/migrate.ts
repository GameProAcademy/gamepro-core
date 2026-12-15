import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.js';

/** Aplica, em ordem e uma única vez, os arquivos NNNN_nome.sql do diretório. Nunca reverte. */
export async function migrate(db: Db, dir: string): Promise<string[]> {
  await db.exec(
    `create table if not exists schema_migrations (
       version text primary key,
       applied_at timestamptz not null default now()
     )`,
  );
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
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
