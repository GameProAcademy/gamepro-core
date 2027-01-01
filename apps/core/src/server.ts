import type { BillingContext } from './billing/notify.js';
import { createStripeApi } from './billing/stripe-api.js';
import { gaFromEnv, loadEnv, mailConfigFromEnv } from './env.js';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { buildApp } from './app.js';
import { startJobs } from './jobs.js';
import { createSender } from './mail/outbox.js';
import { createActivityGate } from './lib/activity.js';
import { countryOfIp } from './lib/geoip.js';

const env = loadEnv();
const db = createPgDb(env.DATABASE_URL, sslFromEnv(env));
// Sem pedidos, as tarefas de fundo param de consultar o banco para ele poder dormir (lib/activity.ts).
const activity = createActivityGate();
const { app, deliverPlatformEvents, beforeRest } = await buildApp(env, db, { activity });

// Carrega a base IP → país em segundo plano (só pré-seleciona o país no cadastro).
setTimeout(() => countryOfIp('1.1.1.1'), 1_000).unref();

const ctx: BillingContext = {
  issuer: env.ISSUER,
  mail: mailConfigFromEnv(env),
  legacyCustomerEmails: env.BILLING_LEGACY_EMAILS === 'true',
  linkKeys: env.COOKIE_KEYS.split(',').map((k) => k.trim()),
};
const stopJobs = startJobs({
  db,
  activity,
  log: app.log,
  graceDays: env.BILLING_GRACE_DAYS,
  ctx,
  sender: createSender(ctx.mail),
  ga: gaFromEnv(env),
  livemode: env.STRIPE_MODE === 'live',
  stripe: env.STRIPE_SECRET_KEY ? createStripeApi(env.STRIPE_SECRET_KEY) : undefined,
  deliverPlatformEvents,
  beforeRest,
});

const shutdown = async () => {
  stopJobs();
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port: env.PORT });
