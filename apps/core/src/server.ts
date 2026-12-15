import { loadEnv } from './env.js';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { buildApp } from './app.js';

const env = loadEnv();
const db = createPgDb(env.DATABASE_URL, sslFromEnv(env));
const { app } = await buildApp(env, db);

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port: env.PORT });
