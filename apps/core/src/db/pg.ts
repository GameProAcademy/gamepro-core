import pg from 'pg';
import type { Db, SqlParam } from './db.js';

interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

function wrap(q: Queryable, pool: pg.Pool | null): Db {
  const db: Db = {
    async query<T>(text: string, params: readonly SqlParam[] = []) {
      const res = await q.query(text, [...params]);
      return res.rows as T[];
    },
    async exec(text) {
      await q.query(text);
    },
    async transaction(fn) {
      if (!pool) return fn(db);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn(wrap(client, null));
        await client.query('commit');
        return result;
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      if (pool) await pool.end();
    },
  };
  return db;
}

export function createPgDb(connectionString: string, opts: { ssl: boolean }): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ssl: opts.ssl ? { rejectUnauthorized: true } : undefined,
  });
  return wrap(pool, pool);
}
