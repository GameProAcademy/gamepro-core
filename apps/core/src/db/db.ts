/**
 * Camada mínima de acesso a PostgreSQL. Produção usa `pg` (Supabase próprio do Core);
 * os testes usam PGlite (PostgreSQL real compilado para WASM), com o mesmo SQL.
 */
export type SqlParam = string | number | boolean | null | Date | string[] | Record<string, unknown>;

export interface Db {
  query<T>(text: string, params?: readonly SqlParam[]): Promise<T[]>;
  /** Executa SQL com múltiplos comandos e sem parâmetros (migrations). */
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function one<T>(
  db: Db,
  text: string,
  params?: readonly SqlParam[],
): Promise<T | undefined> {
  const rows = await db.query<T>(text, params);
  return rows[0];
}
