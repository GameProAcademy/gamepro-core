/**
 * Ensaio em tempo real (cerca de 75 min) com o servidor compilado, os intervalos de produção e um banco que dorme
 * após 5 min. Fora do CI pela duração. Uso: TEST_POSTGRES_URL=… PRELOAD=… npx tsx test-pg/real-time.manual.ts
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { seedTestModePolicies, TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { storeEvent, stripeEventSchema } from '../src/billing/events.js';
import { signStripePayload } from '../src/billing/signature.js';
import { generateSigningJwks } from '../src/oidc/keys.js';
import { fakeSmtp, freshDb, newKey, sleep, sleepyPostgres, until } from './rig.js';

const MIN = 60_000;
const t0 = Date.now();
const say = (m: string) =>
  console.log(
    `[${((Date.now() - t0) / MIN).toFixed(1).padStart(5)} min] ${new Date().toISOString()} ${m}`,
  );
const admin = await freshDb();
await seedTestModePolicies(admin, 'test');
const smtp = await fakeSmtp();
const neon = await sleepyPostgres(5 * MIN + 15_000, 500);
let was = false;
setInterval(() => {
  if (neon.state.asleep !== was) say(neon.state.asleep ? 'banco DORMIU' : 'banco ACORDOU');
  was = neon.state.asleep;
}, 200);
const SECRET = 'whsec_testonly0123456789abcdef';
const env = {
  PATH: process.env.PATH,
  NODE_OPTIONS: `--import ${process.env.PRELOAD}`,
  NODE_ENV: 'development',
  PORT: '3999',
  ISSUER: 'http://127.0.0.1:3999',
  DATABASE_URL: neon.url,
  DATABASE_SSL: 'false',
  COOKIE_KEYS: randomBytes(24).toString('hex'),
  OIDC_JWKS: await generateSigningJwks(),
  CLIENT_SECRET_ENCRYPTION_KEY: newKey(),
  MAIL_TRANSPORT: 'smtp',
  SMTP_URL: smtp.url,
  MAIL_FROM: 'GamePro <id@example.com>',
  STRIPE_WEBHOOK_SECRET: SECRET,
  STRIPE_SECRET_KEY: 'rk_test_dementira',
};
// O Railway pergunta a cada 30 s, o tempo todo.
setInterval(() => void fetch(`${env.ISSUER}/ready`).catch(() => undefined), 30_000);
const start = () => {
  const p = spawn('node', ['dist/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = (b: Buffer) =>
    b
      .toString()
      .split('\n')
      .filter((l) => /"level":(40|50|60)|billing reconcile|Error/.test(l))
      .forEach((l) => say(`log: ${l.slice(0, 260)}`));
  p.stdout.on('data', out);
  p.stderr.on('data', out);
  p.on('exit', (c, s) => say(`servidor saiu (código ${c}, sinal ${s})`));
  return p;
};
const ev = (n: number, status: string, created: number) =>
  stripeEventSchema.parse({
    id: `evt_real${n}`,
    object: 'event',
    type: 'customer.subscription.updated',
    livemode: false,
    created,
    data: {
      object: {
        id: 'sub_R',
        object: 'subscription',
        customer: 'cus_R',
        status,
        currency: 'brl',
        cancel_at_period_end: false,
        metadata: { gamepro_origin: 'core' },
        items: {
          data: [
            {
              price: { id: 'price_R', product: TEST_MODE_PASS_PRODUCT },
              quantity: 1,
              current_period_end: 2_000_000_000,
            },
          ],
        },
      },
    },
  });
const state = async () =>
  (
    await admin.query<{ s: string }>(
      `select string_agg(stripe_event_id || '=' || status, ' ' order by id) as s from stripe_webhook_events`,
    )
  )[0]?.s;
const waitEvent = async (n: number, ms: number) => {
  const a = Date.now();
  await until(
    `evento ${n}`,
    async () => (await state())?.includes(`evt_real${n}=processed`) ?? false,
    ms,
  );
  say(`evento ${n} processado ${((Date.now() - a) / 1000).toFixed(1)} s depois`);
};
const T = Math.floor(t0 / 1000);
const post = async (n: number, status: string) => {
  const body = JSON.stringify(ev(n, status, T + n));
  const a = Date.now();
  const r = await fetch(`http://127.0.0.1:3999/v1/stripe/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': signStripePayload(body, SECRET, Math.floor(Date.now() / 1000)),
    },
    body,
  });
  say(`webhook ${n}: HTTP ${r.status} em ${Date.now() - a} ms`);
};

let core = start();
await until('servidor no ar', () =>
  fetch('http://127.0.0.1:3999/health').then(
    (r) => r.ok,
    () => false,
  ),
);
say('servidor no ar (intervalos de produção)');
await post(1, 'active');
await waitEvent(1, 30_000);
await until('dormir', () => neon.state.asleep, 20 * MIN);
await sleep(2 * MIN);
await post(2, 'past_due');
await waitEvent(2, 30_000);
await until('dormir', () => neon.state.asleep, 20 * MIN);
say('deploy com o banco dormindo: SIGTERM');
core.kill('SIGTERM');
await sleep(3_000);
await storeEvent(admin, ev(3, 'active', T + 3));
core = start();
await waitEvent(3, 60_000);
await until('dormir', () => neon.state.asleep, 20 * MIN);
await storeEvent(admin, ev(4, 'past_due', T + 4));
say('evento 4 gravado por fora, sem nenhum pedido: só a ronda pode achar');
await waitEvent(4, 75 * MIN);
await until('dormir', () => neon.state.asleep, 20 * MIN);
say(
  `fim: dormiu ${neon.state.sleeps}x, acordou ${neon.state.wakes}x, ligado ${(neon.state.onMs / MIN).toFixed(1)} de ${((Date.now() - t0) / MIN).toFixed(1)} min; ${await state()}`,
);
core.kill('SIGTERM');
await sleep(1_000);
process.exit(0);
