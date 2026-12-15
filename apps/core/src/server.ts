import { loadEnv } from './env.js';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { buildApp } from './app.js';
import { createSender, drainOutbox } from './mail/outbox.js';
import { expireGracePeriods, processPendingEvents } from './billing/processor.js';

const env = loadEnv();
const db = createPgDb(env.DATABASE_URL, sslFromEnv(env));
const { app } = await buildApp(env, db);

// Worker de e-mail no mesmo processo (ADR-0001): só ativo com MAIL_TRANSPORT=smtp.
const sender = createSender({
  transport: env.MAIL_TRANSPORT,
  smtpUrl: env.SMTP_URL,
  from: env.MAIL_FROM,
});
const mailTimer = sender
  ? setInterval(() => {
      drainOutbox(db, sender).catch((err: unknown) => app.log.error({ err }, 'mail outbox'));
    }, 5_000)
  : undefined;

// Processador de eventos Stripe e expiração de carências (mesmo processo; ver ADR-0010).
const billingTimer = setInterval(() => {
  processPendingEvents(db, { graceDays: env.BILLING_GRACE_DAYS })
    .then(() => expireGracePeriods(db))
    .catch((err: unknown) => app.log.error({ err }, 'billing processor'));
}, 10_000);

const shutdown = async () => {
  if (mailTimer) clearInterval(mailTimer);
  clearInterval(billingTimer);
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port: env.PORT });
