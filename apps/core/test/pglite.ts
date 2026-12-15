import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'node:url';
import type { Db, SqlParam } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';

interface PgliteLike {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(text: string): Promise<unknown>;
}

function wrap(q: PgliteLike, root: PGlite | null): Db {
  const db: Db = {
    async query<T>(text: string, params: readonly SqlParam[] = []) {
      return (await q.query<T>(text, [...params])).rows;
    },
    async exec(text) {
      await q.exec(text);
    },
    async transaction(fn) {
      if (!root) return fn(db);
      return root.transaction((tx) => fn(wrap(tx, null)));
    },
    async close() {
      if (root) await root.close();
    },
  };
  return db;
}

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations', import.meta.url));

/** Banco PostgreSQL real em memória, já migrado. */
export async function createTestDb(): Promise<Db> {
  const pg = await PGlite.create();
  const db = wrap(pg, pg);
  await migrate(db, MIGRATIONS_DIR);
  return db;
}
