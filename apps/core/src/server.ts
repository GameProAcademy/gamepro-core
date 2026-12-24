import { provisionEntitledUsers } from './identity/platform-accounts.js';
import { expireTimedGrants } from './billing/reviews.js';
import { loadEnv, mailConfigFromEnv } from './env.js';
import { createPgDb, sslFromEnv } from './db/pg.js';
import { buildApp } from './app.js';
import { createSender, drainOutbox } from './mail/outbox.js';
import { createActivityGate } from './lib/activity.js';
import { countryOfIp } from './lib/geoip.js';
import {
  expireGracePeriods,
  processPendingEvents,
  sendGraceReminders,
} from './billing/processor.js';
import { reconcileSubscriptions } from './billing/reconcile.js';
import { createStripeApi } from './billing/stripe-api.js';
import type { BillingContext } from './billing/notify.js';

const env = loadEnv();
const db = createPgDb(env.DATABASE_URL, sslFromEnv(env));
// Sem pedidos, as tarefas abaixo param de consultar o banco para ele poder dormir (lib/activity.ts).
const activity = createActivityGate();
const { app, deliverPlatformEvents } = await buildApp(env, db, { activity });

// Worker de e-mail no mesmo processo (ADR-0001): só ativo com MAIL_TRANSPORT=smtp.
const sender = createSender(mailConfigFromEnv(env));
const mailTimer = sender
  ? setInterval(() => {
      if (!activity.awake()) return;
      drainOutbox(db, sender).catch((err: unknown) => app.log.error({ err }, 'mail outbox'));
    }, 5_000)
  : undefined;

// Processador de eventos Stripe e expiração de carências (mesmo processo; ver ADR-0011).
const billingCtx: BillingContext = {
  issuer: env.ISSUER,
  mail: mailConfigFromEnv(env),
  legacyCustomerEmails: env.BILLING_LEGACY_EMAILS === 'true',
};
// Carrega a base IP → país em segundo plano (só pré-seleciona o país no cadastro).
setTimeout(() => countryOfIp('1.1.1.1'), 1_000).unref();

const billingTimer = setInterval(() => {
  if (!activity.awake()) return;
  processPendingEvents(db, { graceDays: env.BILLING_GRACE_DAYS, ctx: billingCtx })
    .then(() => sendGraceReminders(db, new Date(), billingCtx))
    .then(() => expireGracePeriods(db, new Date(), billingCtx))
    .then(() => expireTimedGrants(db, new Date()))
    .catch((err: unknown) => app.log.error({ err }, 'billing processor'));
}, 10_000);
// Reconciliação automática a cada 6 h (só com chave da Stripe configurada; somente leitura na Stripe).
const stripeApi = env.STRIPE_SECRET_KEY ? createStripeApi(env.STRIPE_SECRET_KEY) : undefined;
const runReconcile = (api: NonNullable<typeof stripeApi>) =>
  reconcileSubscriptions(db, api, { graceDays: env.BILLING_GRACE_DAYS })
    .then((r) => app.log.info({ checked: r.checked, drift: r.drift }, 'billing reconcile'))
    .catch((err: unknown) => app.log.error({ err }, 'billing reconcile'));
const reconcileTimer = stripeApi
  ? setInterval(() => void runReconcile(stripeApi), 6 * 3_600_000)
  : undefined;
// Primeira reconciliação 2 min depois do boot: cada deploy reiniciava o relógio de 6 h, e a reconciliação
// (disputas, duplicidades, revisões) podia nunca rodar.
const firstReconcile = stripeApi
  ? setTimeout(() => void runReconcile(stripeApi), 120_000)
  : undefined;

// Avisos às plataformas (criar, inativar, reativar e excluir contas): reenvio do que ficou na fila.
const platformTimer = setInterval(() => {
  if (!activity.awake()) return;
  // Contas criadas pelo billing ganham conta nas plataformas antes da entrega (a foto dos direitos vai
  // de novo assim que a conta é criada lá).
  provisionEntitledUsers(db)
    .then(() => deliverPlatformEvents())
    .catch((err: unknown) => app.log.error({ err }, 'platform events'));
}, 30_000);

const shutdown = async () => {
  clearInterval(platformTimer);
  if (mailTimer) clearInterval(mailTimer);
  clearInterval(billingTimer);
  if (reconcileTimer) clearInterval(reconcileTimer);
  if (firstReconcile) clearTimeout(firstReconcile);
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

await app.listen({ host: '0.0.0.0', port: env.PORT });
