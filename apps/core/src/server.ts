import { loadEnv } from './env.js';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { buildApp } from './app.js';
import { createSender, drainOutbox } from './mail/outbox.js';
import { expireGracePeriods, processPendingEvents } from './billing/processor.js';
import { reconcileSubscriptions } from './billing/reconcile.js';
import { createStripeApi } from './billing/stripe-api.js';
import type { BillingContext } from './billing/notify.js';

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
const billingCtx: BillingContext = {
  issuer: env.ISSUER,
  mail: { transport: env.MAIL_TRANSPORT, smtpUrl: env.SMTP_URL, from: env.MAIL_FROM },
  legacyCustomerEmails: env.BILLING_LEGACY_EMAILS === 'true',
};
const billingTimer = setInterval(() => {
  processPendingEvents(db, { graceDays: env.BILLING_GRACE_DAYS, ctx: billingCtx })
    .then(() => expireGracePeriods(db, new Date(), billingCtx))
    .catch((err: unknown) => app.log.error({ err }, 'billing processor'));
}, 10_000);
// Reconciliação automática a cada 6 h (só com chave da Stripe configurada; somente leitura na Stripe).
const stripeApi = env.STRIPE_SECRET_KEY ? createStripeApi(env.STRIPE_SECRET_KEY) : undefined;
const reconcileTimer = stripeApi
  ? setInterval(() => {
      reconcileSubscriptions(db, stripeApi, { graceDays: env.BILLING_GRACE_DAYS })
        .then((r) => app.log.info({ checked: r.checked, drift: r.drift }, 'billing reconcile'))
        .catch((err: unknown) => app.log.error({ err }, 'billing reconcile'));
    }, 6 * 3_600_000)
  : undefined;

const shutdown = async () => {
  if (mailTimer) clearInterval(mailTimer);
  clearInterval(billingTimer);
  if (reconcileTimer) clearInterval(reconcileTimer);
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port: env.PORT });
