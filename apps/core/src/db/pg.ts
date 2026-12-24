import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Db, SqlParam } from './db.js';

interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

type Report = (err: Error) => void;

function wrap(q: Queryable, pool: pg.Pool | null, report: Report): Db {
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
      // Fora do pool, a conexão não tem quem ouça o erro dela: sem isto, uma queda entre duas consultas
      // da transação derrubaria o processo inteiro. O banco desfaz sozinho o que não foi confirmado.
      let broken: Error | undefined;
      const onError = (err: Error) => {
        broken = err;
        report(err);
      };
      client.on('error', onError);
      try {
        await client.query('begin');
        const result = await fn(wrap(client, null, report));
        await client.query('commit');
        return result;
      } catch (err) {
        // O erro que importa é o primeiro; se nem o rollback passa, a conexão não volta para o pool.
        await client.query('rollback').catch((e: unknown) => {
          broken ??= e instanceof Error ? e : new Error('rollback');
        });
        throw err;
      } finally {
        client.removeListener('error', onError);
        client.release(broken);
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

/**
 * Uma linha por conexão perdida, com o código e a mensagem do banco. O objeto do erro não vai para o log:
 * o `pg` pendura nele a conexão inteira.
 */
export function reportConnectionLost(err: Error & { code?: unknown }): void {
  console.error(
    JSON.stringify({
      level: 50,
      time: Date.now(),
      msg: 'database connection lost',
      code: typeof err.code === 'string' ? err.code : undefined,
      error: err.message.slice(0, 200),
    }),
  );
}

export function createPgDb(
  connectionString: string,
  opts: { ssl: boolean; ca?: string; onConnectionLost?: (err: Error) => void },
): Db {
  if (opts.ssl && /[?&]sslmode=/.test(connectionString)) {
    // node-pg deixa `sslmode` da URL sobrescrever a configuração abaixo; exigimos a nossa.
    throw new Error('Remova sslmode de DATABASE_URL; o TLS é configurado pelo Core');
  }
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ssl: opts.ssl ? { rejectUnauthorized: true, ...(opts.ca ? { ca: opts.ca } : {}) } : undefined,
  });
  // Conexão ociosa encerrada pelo banco (ele dormiu, reiniciou ou a rede caiu): o pool já a descartou e abre
  // outra no próximo uso. Sem ouvinte, o Node derrubaria o processo. Consultas em andamento não passam por
  // aqui: elas falham para quem as pediu.
  const report = opts.onConnectionLost ?? reportConnectionLost;
  pool.on('error', report);
  return wrap(pool, pool, report);
}
