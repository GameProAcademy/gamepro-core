import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

/** CA raiz pública do Supabase (verificação TLS completa do certificado do banco). */
export function readSupabaseCa(): string {
  // O código pode rodar de src/db (tsx) ou de dist/ (bundle); o cwd pode ser a raiz ou apps/core.
  const file = 'certs/supabase-root-2021.crt';
  const candidates = [
    fileURLToPath(new URL(`../../${file}`, import.meta.url)),
    fileURLToPath(new URL(`../${file}`, import.meta.url)),
    resolve(process.cwd(), file),
    resolve(process.cwd(), 'apps/core', file),
  ];
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error('CA do Supabase não encontrado');
  return readFileSync(found, 'utf8');
}

/** Opções de TLS a partir do ambiente (DATABASE_SSL e DATABASE_SSL_CA). */
export function sslFromEnv(env: { DATABASE_SSL?: string; DATABASE_SSL_CA?: string }): {
  ssl: boolean;
  ca?: string;
} {
  const ssl = env.DATABASE_SSL !== 'false';
  return ssl && env.DATABASE_SSL_CA === 'supabase' ? { ssl, ca: readSupabaseCa() } : { ssl };
}

/**
 * URL para migrations: a conexão **direta** (`DATABASE_URL_UNPOOLED`) quando existe. Poolers em modo
 * transação (Neon `-pooler`, PgBouncer) não servem para DDL longo; o tráfego do app usa `DATABASE_URL`.
 */
export function migrationDatabaseUrl(env: {
  DATABASE_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
}): string | undefined {
  return env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
}

export function createPgDb(connectionString: string, opts: { ssl: boolean; ca?: string }): Db {
  if (opts.ssl && /[?&]sslmode=/.test(connectionString)) {
    // node-pg deixa `sslmode` da URL sobrescrever a configuração abaixo; exigimos a nossa.
    throw new Error('Remova sslmode de DATABASE_URL; o TLS é configurado pelo Core');
  }
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ssl: opts.ssl ? { rejectUnauthorized: true, ...(opts.ca ? { ca: opts.ca } : {}) } : undefined,
  });
  // O banco pode encerrar conexões ociosas ao dormir; sem ouvinte, o erro derrubaria o processo.
  pool.on('error', () => undefined);
  return wrap(pool, pool);
}
