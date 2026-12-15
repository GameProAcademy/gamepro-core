import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createPgDb, migrationDatabaseUrl, sslFromEnv } from './pg.js';
import { migrate } from './migrate.js';

const url = migrationDatabaseUrl(process.env);
if (!url) {
  console.error('DATABASE_URL_UNPOOLED/DATABASE_URL não definida');
  process.exit(1);
}
const dir =
  process.env.MIGRATIONS_DIR ??
  resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../db/migrations');
const db = createPgDb(url, sslFromEnv(process.env));
try {
  const applied = await migrate(db, dir);
  console.log(applied.length ? `Aplicadas: ${applied.join(', ')}` : 'Nenhuma migration pendente');
} finally {
  await db.close();
}
