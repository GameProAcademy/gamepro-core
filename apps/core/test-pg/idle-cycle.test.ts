/**
 * O banco dorme e nada se perde. Servidor HTTP e tarefas do Core de verdade, PostgreSQL de verdade atrás de um
 * proxy que dorme como o Neon, Stripe e e-mail de mentira. Tempos comprimidos; as proporções são as reais
 * (a janela é maior que as tarefas, o sono vem depois da janela, a ronda depois do sono).
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { seedTestModePolicies, TEST_MODE_PASS_PRODUCT } from '../src/billing/catalog.js';
import { storeEvent, stripeEventSchema, type StripeEvent } from '../src/billing/events.js';
import { signStripePayload } from '../src/billing/signature.js';
import type { StripeApi } from '../src/billing/stripe-api.js';
import type { Db } from '../src/db/db.js';
import { createPgDb } from '../src/db/pg.js';
import type { Env } from '../src/env.js';
import { enqueueEntitlementsEvent } from '../src/billing/entitlement-events.js';
import { createClient } from '../src/identity/clients.js';
import { registerUser } from '../src/identity/users.js';
import { nextDueAt, startJobs } from '../src/jobs.js';
import { createActivityGate } from '../src/lib/activity.js';
import { SecretBox } from '../src/lib/secret-box.js';
import { createSender, enqueueEmail } from '../src/mail/outbox.js';
import { generateSigningJwks } from '../src/oidc/keys.js';
import { fakeSmtp, freshDb, newKey, sleep, sleepyPostgres, until } from './rig.js';

const SECRET = 'whsec_testonly0123456789abcdef';
const TIMES = { awake: 900, sweepEvery: 6_000, sweep: 700 };
const EVERY = {
  mail: 60,
  billing: 100,
  platform: 200,
  watch: 60,
  reconcile: 3_600_000,
  firstReconcile: 3_600_000,
};
const IDLE = 900;
const COLD = 300;
const nowS = () => Math.floor(Date.now() / 1000);
const jwks = await generateSigningJwks();
const key = newKey();

let seq = 0;
const event = (type: string, object: Record<string, unknown>, created: number): StripeEvent =>
  stripeEventSchema.parse({
    id: `evt_idle${++seq}x${created}`,
    object: 'event',
    type,
    livemode: false,
    created,
    data: { object },
  });
const subscription = (status: string, extra: Record<string, unknown> = {}) => ({
  id: 'sub_A1',
  object: 'subscription',
  customer: 'cus_A1',
  status,
  currency: 'brl',
  cancel_at_period_end: false,
  canceled_at: null,
  metadata: { gamepro_origin: 'core' },
  items: {
    data: [
      {
        price: { id: 'price_teste', product: TEST_MODE_PASS_PRODUCT },
        quantity: 1,
        current_period_end: 2_000_000_000,
      },
    ],
  },
  ...extra,
});
const checkout = (user: string) => ({
  id: 'cs_test_A1',
  object: 'checkout.session',
  mode: 'subscription',
  customer: 'cus_A1',
  subscription: 'sub_A1',
  client_reference_id: user,
  customer_details: { email: 'jogador@example.com' },
});

let admin: Db;
let smtp: Awaited<ReturnType<typeof fakeSmtp>>;
let neon: Awaited<ReturnType<typeof sleepyPostgres>>;
let user: string;
let stops: (() => Promise<void>)[] = [];
/** O que as plataformas receberam, em ordem de chegada. */
let platform: { type: string; version?: string }[] = [];
let platformDown = false;

/** Um processo do Core: servidor, tarefas e pool próprios. `stop` é o SIGTERM do deploy. */
async function boot(opts: { stripe?: StripeApi; every?: Partial<typeof EVERY> } = {}) {
  const lost: string[] = [];
  const errors: string[] = [];
  const db = createPgDb(neon.url, {
    ssl: false,
    onConnectionLost: (e) => void lost.push(e.message),
  });
  const env: Env = {
    NODE_ENV: 'test',
    PORT: 0,
    ISSUER: 'http://127.0.0.1',
    DATABASE_URL: neon.url,
    DATABASE_SSL: 'false',
    DATABASE_SSL_CA: 'system',
    COOKIE_KEYS: randomBytes(24).toString('hex'),
    OIDC_JWKS: jwks,
    CLIENT_SECRET_ENCRYPTION_KEY: key,
    MAIL_TRANSPORT: 'smtp',
    SMTP_URL: smtp.url,
    MAIL_FROM: 'GamePro <id@example.com>',
    ALLOW_LOOPBACK_REDIRECTS: 'false',
    STRIPE_WEBHOOK_SECRET: SECRET,
    STRIPE_MODE: 'test',
    BILLING_GRACE_DAYS: 7,
    BILLING_LEGACY_EMAILS: 'false',
    BILLING_LEGACY_IMPORT: 'disabled',
  };
  const activity = createActivityGate(Date.now, TIMES);
  const { app, deliverPlatformEvents, beforeRest } = await buildApp(env, db, { activity });
  const mail = { transport: 'smtp' as const, smtpUrl: smtp.url, from: env.MAIL_FROM };
  const stopJobs = startJobs(
    {
      db,
      activity,
      log: {
        info: () => undefined,
        error: (d, m) =>
          void errors.push(`${m}: ${d.err instanceof Error ? d.err.message : String(d.err)}`),
      },
      graceDays: 7,
      ctx: { issuer: 'http://127.0.0.1', mail, legacyCustomerEmails: false },
      sender: createSender(mail),
      stripe: opts.stripe,
      deliverPlatformEvents,
      beforeRest,
    },
    { ...EVERY, ...opts.every },
  );
  await app.listen({ host: '127.0.0.1', port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    stopJobs();
    await app.close();
    await db.close();
  };
  stops.push(stop);
  const webhook = (e: StripeEvent) => {
    const body = JSON.stringify(e);
    return fetch(`${base}/v1/stripe/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signStripePayload(body, SECRET, nowS()),
      },
      body,
    });
  };
  return { base, db, activity, lost, errors, stop, webhook };
}
const asleep = () => until('o banco dormir', () => neon.state.asleep);
const status = async (table: string, extra = '') =>
  (await admin.query<{ status: string }>(`select status from ${table} ${extra} order by id`)).map(
    (r) => r.status,
  );
const grants = async () =>
  (
    await admin.query<{ s: string }>(
      `select app_key || ':' || status as s from entitlement_grants order by 1`,
    )
  ).map((r) => r.s);
const ACTIVE = ['academy:active', 'community:active', 'cs2pro:active'];

const receiver = createServer((req, res) => {
  let body = '';
  req.on('data', (b: Buffer) => (body += b.toString()));
  req.on('end', () => {
    if (platformDown) return void res.writeHead(503).end();
    const jwt = new URLSearchParams(body).get('event_token') ?? '';
    const claims = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString()) as {
      event: { type: string; data: { version?: string } };
    };
    platform.push({ type: claims.event.type, version: claims.event.data.version });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"result":"created"}');
  });
});
await new Promise<void>((ok) => receiver.listen(0, '127.0.0.1', ok));
receiver.unref();

beforeEach(async () => {
  platform = [];
  platformDown = false;
  stops = [];
  admin = await freshDb();
  await seedTestModePolicies(admin, 'test');
  smtp = await fakeSmtp();
  neon = await sleepyPostgres(IDLE, COLD);
  const r = await registerUser(admin, {
    email: 'jogador@example.com',
    password: 'correct horse battery',
    displayName: 'Jogador',
    gameNick: 'Jogador',
    locale: 'pt-BR',
  });
  if (!r.ok) throw new Error('seed');
  user = r.userId;
  await createClient(
    admin,
    new SecretBox(key),
    {
      clientId: 'cs2pro-web',
      applicationKey: 'cs2pro',
      name: 'CS2',
      type: 'public',
      redirectUris: ['http://localhost:5173/cb'],
      postLogoutRedirectUris: [],
    },
    { allowLoopback: true },
  );
  await admin.query(`update oauth_clients set events_uri = $1`, [
    `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/eventos`,
  ]);
  await admin.query('delete from product_events');
});
afterEach(async () => {
  for (const s of stops) await s();
  neon.close();
  smtp.close();
  await admin.close();
});

describe('ciclo de inatividade', () => {
  it('pedido, janela, parada, sono, primeiro acesso, retomada: nada perdido, nada repetido', async () => {
    const core = await boot();
    const T = nowS() - 100;
    // 1–2. Webhooks de verdade abrem a janela e são processados nela, com conta e avisos nas plataformas.
    for (const e of [
      event('customer.subscription.created', subscription('active'), T),
      event('checkout.session.completed', checkout(user), T + 1),
    ])
      expect((await core.webhook(e)).status).toBe(200);
    await until('direitos liberados', async () => (await grants()).join() === ACTIVE.join());
    await until('plataforma avisada', () => platform.some((p) => p.type === 'entitlements.update'));
    // 3–4. Sem pedidos, as tarefas param e o banco dorme. Verificação de saúde não o acorda.
    await asleep();
    const quietSince = neon.state.queriesAt.length;
    expect((await fetch(`${core.base}/health`)).status).toBe(200);
    await sleep(IDLE);
    expect(neon.state.asleep).toBe(true);
    expect(neon.state.queriesAt.length).toBe(quietSince);
    // 5–6. O primeiro acesso acorda o banco, espera e responde certo, com conexões novas.
    const wakes = neon.state.wakes;
    const start = Date.now();
    const cancel = event(
      'customer.subscription.deleted',
      subscription('canceled', { canceled_at: T + 5 }),
      T + 5,
    );
    const res = await core.webhook(cancel);
    expect(await res.json()).toEqual({ received: true, duplicate: false });
    expect(Date.now() - start).toBeGreaterThanOrEqual(COLD - 20);
    expect(neon.state.wakes).toBe(wakes + 1);
    // 7–8. As tarefas voltam sozinhas e tratam o que chegou. A Stripe repetir o evento não muda nada.
    await until('acesso encerrado', async () =>
      (await grants()).every((g) => g.endsWith(':expired')),
    );
    expect(await (await core.webhook(cancel)).json()).toEqual({ received: true, duplicate: true });
    expect(await status('stripe_webhook_events')).toEqual(['processed', 'processed', 'processed']);
    // E dorme de novo.
    await asleep();
    expect(core.errors).toEqual([]);
  });

  it('a verificação do Railway, repetida o tempo todo em /ready, não impede o sono', async () => {
    const core = await boot();
    const seen: number[] = [];
    // Mais frequente que o sono do banco, como na produção (30 s contra 5 min).
    const probe = setInterval(
      () => void fetch(`${core.base}/ready`).then((r) => seen.push(r.status)),
      IDLE / 10,
    );
    try {
      await asleep();
      const [queries, answers] = [neon.state.queriesAt.length, seen.length];
      await sleep(IDLE * 2);
      expect(neon.state.asleep).toBe(true);
      expect(neon.state.queriesAt.length).toBe(queries);
      expect(seen.length).toBeGreaterThan(answers + 10);
      expect(new Set(seen)).toEqual(new Set([200]));
    } finally {
      clearInterval(probe);
    }
  });

  it('/ready só dispensa a consulta depois de um sim: sem confirmação, ou após falha, pergunta ao banco', async () => {
    const core = await boot();
    const ready = async () => (await fetch(`${core.base}/ready`)).status;
    // Nunca confirmado: consulta mesmo com o banco dormindo.
    await asleep();
    const wakes = neon.state.wakes;
    expect(await ready()).toBe(200);
    expect(neon.state.wakes).toBe(wakes + 1);
    // Falhou durante a atividade: o "sim" anterior não vale mais, nem com tudo parado de novo.
    await admin.exec('alter table schema_migrations rename to escondida');
    core.activity.touch();
    expect(await ready()).toBe(503);
    await until('a janela fechar', () => !core.activity.awake());
    expect(await ready()).toBe(503);
    await admin.exec('alter table escondida rename to schema_migrations');
    expect(await ready()).toBe(200);
  });

  it('item agendado acorda o banco na hora certa, sem esperar a ronda', async () => {
    const core = await boot();
    await asleep();
    // Sem pedido nenhum: a pergunta ao fechar a janela é que descobre isto. Entra enquanto está acordado.
    await core.webhook(event('customer.created', { id: 'cus_X', object: 'customer' }, nowS()));
    const due = Date.now() + TIMES.awake + IDLE + 900;
    await admin.query(
      `insert into email_outbox (to_address, template, locale, subject, html, text_body, status, attempts, next_attempt_at)
       values ('agendado@example.com', 'verify_email', 'pt-BR', 'x', '<p>x</p>', 'x', 'pending', 1, $1)`,
      [new Date(due)],
    );
    await asleep();
    expect(smtp.state.got).toHaveLength(0);
    await until('e-mail agendado', () => smtp.state.got.length === 1);
    expect(Date.now() - due).toBeGreaterThanOrEqual(0);
    // Bem antes da ronda (que só viria 6 s depois da janela).
    expect(Date.now() - due).toBeLessThan(COLD + 700);
    await sleep(400);
    expect(smtp.state.got).toHaveLength(1);
  });

  it('item que vence entre a última passada da tarefa e o fim da janela não espera a ronda', async () => {
    // Uma passada a cada 600 ms numa janela de 900: sempre sobra um trecho final sem passada.
    const core = await boot({ every: { mail: 600 } });
    await asleep();
    await core.webhook(event('customer.created', { id: 'cus_Y', object: 'customer' }, nowS()));
    const close = Date.now() + TIMES.awake;
    for (let ms = -600; ms < 0; ms += 50)
      await admin.query(
        `insert into email_outbox (to_address, template, locale, subject, html, text_body, status, attempts, next_attempt_at)
         values ($1, 'verify_email', 'pt-BR', 'x', '<p>x</p>', 'x', 'pending', 1, $2)`,
        [`borda${-ms}@example.com`, new Date(close + ms)],
      );
    await until('todos os e-mails', () => smtp.state.got.length === 12);
    // A ronda só viria 6 s depois do fechamento.
    expect(Date.now() - close).toBeLessThan(3_000);
    await asleep();
    expect(smtp.state.got).toHaveLength(12);
  });

  it('fila maior que uma janela sai inteira, sem parar no meio até a ronda', async () => {
    // 10 mensagens por passada a cada 400 ms: em 900 ms caberiam umas 30.
    const core = await boot({ every: { mail: 400 } });
    await asleep();
    await core.webhook(event('customer.created', { id: 'cus_Z', object: 'customer' }, nowS()));
    const start = Date.now();
    await admin.query(
      `insert into email_outbox (to_address, template, locale, subject, html, text_body, status)
       select 'lote' || n || '@example.com', 'verify_email', 'pt-BR', 'x', '<p>x</p>', 'x', 'pending'
         from generate_series(1, 90) n`,
    );
    await until('o lote inteiro', () => smtp.state.got.length === 90);
    expect(Date.now() - start).toBeLessThan(6_000);
    await asleep();
    expect(smtp.state.got).toHaveLength(90);
  });

  it('a ronda pega o que ninguém anunciou, e um item preso não mantém o banco acordado', async () => {
    await boot();
    await asleep();
    // Entrou por fora, com o banco "dormindo" para o Core, já vencido.
    await storeEvent(admin, event('customer.subscription.created', subscription('active'), nowS()));
    // Preso: vencido e de um cliente sem destino pronto; nunca pode virar um acordar sem fim.
    expect(await nextDueAt(admin, true)).toBeNull();
    await until('ronda', async () => (await status('stripe_webhook_events'))[0] === 'processed');
    await asleep();
    const seen = neon.state.queriesAt.length;
    await sleep(IDLE);
    expect(neon.state.queriesAt.length).toBe(seen);
  });
});

describe('reinício e deploy durante a inatividade', () => {
  it('cada início trata o que ficou na fila e volta a dormir; a ronda continua valendo depois', async () => {
    const T = nowS() - 100;
    let core = await boot();
    await asleep();
    // Três deploys seguidos com o banco dormindo; em cada intervalo sem servidor, algo entra na fila.
    const steps = [
      event('customer.subscription.created', subscription('active'), T),
      event('checkout.session.completed', checkout(user), T + 1),
      event('customer.subscription.updated', subscription('past_due'), T + 2),
    ];
    for (const [i, e] of steps.entries()) {
      await core.stop();
      await storeEvent(admin, e);
      core = await boot();
      await until(`evento ${i + 1}`, async () =>
        (await status('stripe_webhook_events')).every((s) => s === 'processed'),
      );
    }
    expect(await grants()).toEqual(['academy:grace', 'community:grace', 'cs2pro:grace']);
    await asleep();
    // Sem nenhum pedido desde o último início, a ronda ainda acontece.
    await storeEvent(admin, event('customer.subscription.updated', subscription('active'), T + 3));
    await until('ronda após o deploy', async () => (await grants()).join() === ACTIVE.join());
    expect(core.errors).toEqual([]);
  });

  it('dois processos ao mesmo tempo (troca de versão): cada evento e cada e-mail uma vez só', async () => {
    const T = nowS() - 100;
    const [a, b] = [await boot(), await boot()];
    await a.webhook(event('customer.subscription.created', subscription('active'), T));
    await b.webhook(event('checkout.session.completed', checkout(user), T + 1));
    for (let i = 0; i < 25; i++)
      await enqueueEmail(
        admin,
        { transport: 'smtp' },
        {
          userId: user,
          to: `p${i}@example.com`,
          template: 'verify_email',
          locale: 'pt-BR',
          vars: { url: 'https://example.com' },
        },
      );
    await fetch(`${a.base}/`);
    await fetch(`${b.base}/`);
    await until('25 e-mails', async () =>
      (await status('email_outbox')).every((s) => s === 'sent'),
    );
    await until('eventos', async () =>
      (await status('stripe_webhook_events')).every((s) => s === 'processed'),
    );
    const to = smtp.state.got.map((m) => m.to).filter((x) => /^p\d/.test(x));
    expect(to).toHaveLength(25);
    expect(new Set(to).size).toBe(25);
    expect(await grants()).toEqual(ACTIVE);
    const [h] = await admin.query<{ n: number }>(
      `select count(*)::int as n from entitlement_history`,
    );
    expect(h?.n).toBe(3);
  });
});

describe('conexões', () => {
  it('queda com conexão ociosa e no meio de uma transação: aparece, desfaz, e a próxima consulta funciona', async () => {
    const lost: Error[] = [];
    const db = createPgDb(neon.url, { ssl: false, onConnectionLost: (e) => void lost.push(e) });
    await db.exec('create table prova (n int)');
    await db.query('select 1');
    neon.cut();
    await until('aviso da ociosa', () => lost.length === 1);
    expect(await db.query('select 1 as ok')).toEqual([{ ok: 1 }]);
    // Entre duas consultas da transação: antes, este caso derrubava o processo.
    await expect(
      db.transaction(async (tx) => {
        await tx.query('insert into prova values (1)');
        neon.cut();
        await sleep(100);
        await tx.query('insert into prova values (2)');
      }),
    ).rejects.toThrow();
    expect(lost.length).toBeGreaterThanOrEqual(2);
    expect(await db.query('select count(*)::int as n from prova')).toEqual([{ n: 0 }]);
    // O erro de quem consulta continua sendo de quem consulta.
    await expect(db.transaction((tx) => tx.query('select * from nao_existe'))).rejects.toThrow(
      'nao_existe',
    );
    await db.close();
  });

  it('banco fora do ar: o pedido falha, os erros ficam no log, e tudo volta quando ele volta', async () => {
    const core = await boot();
    const T = nowS();
    expect((await core.webhook(event('customer.created', { id: 'cus_X' }, T))).status).toBe(200);
    await admin.exec(`alter table stripe_webhook_events rename to fora_do_ar`);
    const e = event('customer.subscription.created', subscription('active'), T + 1);
    // A Stripe recebe erro e tenta de novo depois: nada é dado como recebido sem estar gravado.
    expect((await core.webhook(e)).status).toBe(500);
    await until('erro no log', () => core.errors.some((x) => x.startsWith('billing processor')));
    await admin.exec(`alter table fora_do_ar rename to stripe_webhook_events`);
    expect((await core.webhook(e)).status).toBe(200);
    await until('processado', async () =>
      (await status('stripe_webhook_events')).every((s) => s !== 'received'),
    );
  });

  it('quedas repetidas durante o processamento: estado final certo e nenhum efeito em dobro', async () => {
    const core = await boot();
    const T = nowS() - 1000;
    const all = [
      event('customer.subscription.created', subscription('active'), T),
      event('checkout.session.completed', checkout(user), T + 1),
    ];
    for (let i = 0; i < 30; i++)
      all.push(
        event(
          'customer.subscription.updated',
          subscription(i % 2 ? 'active' : 'past_due'),
          T + 2 + i,
        ),
      );
    for (const e of all) await storeEvent(admin, e);
    const chaos = setInterval(() => neon.cut(), 35);
    core.activity.touch();
    await until('alguma parte processada sob quedas', async () => {
      core.activity.touch();
      return (await status('stripe_webhook_events')).filter((s) => s === 'processed').length > 5;
    });
    clearInterval(chaos);
    core.activity.touch();
    await until('todos processados', async () => {
      core.activity.touch();
      return (await status('stripe_webhook_events')).every((s) => s === 'processed');
    });
    expect(core.lost.length + core.errors.length).toBeGreaterThan(0);
    expect(await grants()).toEqual(ACTIVE);
    // Uma transição por mudança de estado, na ordem dos fatos: 1 criação + 30 trocas.
    const hist = await admin.query<{ s: string }>(
      `select to_stripe_status as s from billing_subscription_history order by id`,
    );
    expect(hist.map((r) => r.s)).toEqual([
      'active',
      ...Array.from({ length: 30 }, (_, i) => (i % 2 ? 'active' : 'past_due')),
    ]);
  });
});

describe('página pública de planos', () => {
  it('robô não acorda o banco, e uma mudança aparece na visita seguinte', async () => {
    const mode = (value: 'paid' | 'free') =>
      admin.query(
        `insert into billing_settings (key, value) values ('payment_mode', $1::jsonb)
         on conflict (key) do update set value = excluded.value`,
        [JSON.stringify(value)],
      );
    await mode('paid');
    const core = await boot();
    const visit = (headers: Record<string, string> = {}) =>
      fetch(`${core.base}/subscribe?lang=pt-BR&region=BR`, { redirect: 'manual', headers });
    await asleep();
    const quiet = neon.state.queriesAt.length;
    // Nem a primeira visita acorda: a cópia é tirada antes de o banco dormir.
    for (let i = 0; i < 3; i++) expect((await visit()).status).toBe(200);
    expect(neon.state.queriesAt.length).toBe(quiet);
    expect(neon.state.asleep).toBe(true);
    // O modo muda por fora desta página, com atividade no processo (painel, webhook): a cópia deixa de valer.
    await mode('free');
    core.activity.touch();
    const changed = await visit();
    expect([changed.status, changed.headers.get('location')]).toEqual([
      303,
      '/register?lang=pt-BR',
    ]);
    // E continua certa depois que o banco dorme de novo.
    await asleep();
    const before = neon.state.queriesAt.length;
    expect((await visit()).headers.get('location')).toBe('/register?lang=pt-BR');
    expect(neon.state.queriesAt.length).toBe(before);
    expect(core.errors).toEqual([]);
  });
});

describe('cobrança e e-mails, sem nada real', () => {
  it('ordem embaralhada, repetições e sono no meio: vale sempre o fato mais novo', async () => {
    const core = await boot();
    const T = nowS() - 1000;
    await core.webhook(event('customer.subscription.created', subscription('active'), T));
    await core.webhook(event('checkout.session.completed', checkout(user), T + 1));
    const facts = ['past_due', 'active', 'past_due', 'unpaid', 'active', 'past_due', 'active'].map(
      (s, i) => event('customer.subscription.updated', subscription(s), T + 10 + i),
    );
    const shuffled = [...facts, ...facts.slice(2, 5)].sort(() => Math.random() - 0.5);
    for (const [i, e] of shuffled.entries()) {
      if (i === 4) await asleep();
      expect((await core.webhook(e)).status).toBe(200);
      await sleep(Math.random() * 200);
    }
    await until('tudo processado', async () =>
      (await status('stripe_webhook_events')).every((s) => s === 'processed'),
    );
    const [s] = await admin.query<{ stripe_status: string; last: number }>(
      `select stripe_status, last_event_created::int as last from billing_subscriptions`,
    );
    expect(s).toEqual({ stripe_status: 'active', last: T + 16 });
    expect(await grants()).toEqual(ACTIVE);
    expect(await status('stripe_webhook_events')).toHaveLength(9);
    // As fotos de direitos chegam à plataforma com versão crescente.
    await until('fotos entregues', async () =>
      (await status('product_events')).every((x) => x === 'delivered'),
    );
    const versions = platform.flatMap((p) => (p.version ? [Number(p.version)] : []));
    expect(versions).toEqual([...versions].sort((x, y) => x - y));
  });

  it('foto de direitos tirada durante uma mudança ainda não gravada nunca passa à frente dela', async () => {
    const core = await boot();
    const T = nowS() - 100;
    await core.webhook(event('customer.subscription.created', subscription('active'), T));
    await core.webhook(event('checkout.session.completed', checkout(user), T + 1));
    await until('direitos liberados', async () => (await grants()).join() === ACTIVE.join());
    await core.stop();
    await admin.query('delete from product_events');
    // Uma transação suspende o direito e tira a foto; antes de ela gravar, outra tarefa pede a foto da pessoa.
    let late: Promise<unknown> = Promise.resolve();
    await admin.transaction(async (tx) => {
      await tx.query(
        `update entitlement_grants set status = 'suspended' where user_id = $1 and app_key = 'cs2pro'`,
        [user],
      );
      await enqueueEntitlementsEvent(tx, user, ['cs2pro']);
      late = admin.transaction((other) => enqueueEntitlementsEvent(other, user, ['cs2pro']));
      await sleep(300);
    });
    await late;
    // A plataforma guarda a de maior versão: tem de ser a verdade do banco.
    const photos = await admin.query<{ n: number }>(
      `select jsonb_array_length(data->'entitlements') as n from product_events
        where type = 'entitlements.update' order by (data->>'version')::bigint`,
    );
    expect(photos).toHaveLength(2);
    expect(photos.at(-1)?.n).toBe(0);
  });

  it('carência vence com o banco dormindo: suspende na hora, avisa uma vez', async () => {
    const core = await boot();
    const T = nowS() - 100;
    await core.webhook(event('customer.subscription.created', subscription('active'), T));
    await core.webhook(event('checkout.session.completed', checkout(user), T + 1));
    await core.webhook(event('customer.subscription.updated', subscription('past_due'), T + 2));
    await until('carência', async () => (await grants())[0] === 'academy:grace');
    const due = Date.now() + 3_000;
    await admin.query(
      `update billing_subscriptions set grace_until = $1, past_due_since = $1::timestamptz - interval '7 days'`,
      [new Date(due)],
    );
    await asleep();
    expect(Date.now()).toBeLessThan(due);
    await until('suspensa', async () => (await grants()).every((g) => g.endsWith(':suspended')));
    expect(Date.now() - due).toBeLessThan(COLD + 1_000);
    const mails = async () =>
      (
        await admin.query<{ t: string }>(
          `select template as t from email_outbox where template = 'billing_access_suspended'`,
        )
      ).length;
    expect(await mails()).toBe(1);
    await sleep(500);
    expect(await mails()).toBe(1);
  });

  it('e-mail recusado pelo provedor é tentado de novo e chega uma vez', async () => {
    const core = await boot();
    smtp.state.fail = 1;
    await enqueueEmail(
      admin,
      { transport: 'smtp' },
      {
        userId: user,
        to: 'retry@example.com',
        template: 'verify_email',
        locale: 'pt-BR',
        vars: { url: 'https://example.com' },
      },
    );
    core.activity.touch();
    await until('recusa registrada', async () => {
      const [m] = await admin.query<{ attempts: number }>('select attempts from email_outbox');
      return m?.attempts === 1;
    });
    // A espera real é de 60 s: adianta só o relógio desta linha.
    const due = Date.now() + 2_500;
    await admin.query('update email_outbox set next_attempt_at = $1', [new Date(due)]);
    await asleep();
    await until('chegou', () => smtp.state.got.some((m) => m.to === 'retry@example.com'));
    expect(Date.now()).toBeGreaterThanOrEqual(due);
    await sleep(400);
    expect(smtp.state.got.filter((m) => m.to === 'retry@example.com')).toHaveLength(1);
    expect(await status('email_outbox')).toEqual(['sent']);
  });

  it('plataforma fora do ar: o aviso espera na fila e sai quando ela volta', async () => {
    platformDown = true;
    const core = await boot();
    const T = nowS() - 100;
    await core.webhook(event('customer.subscription.created', subscription('active'), T));
    await core.webhook(event('checkout.session.completed', checkout(user), T + 1));
    await until('tentou', async () => {
      const [p] = await admin.query<{ n: number }>(
        'select coalesce(max(attempts), 0)::int as n from product_events',
      );
      return (p?.n ?? 0) >= 1;
    });
    await sleep(300);
    expect((await status('product_events')).every((s) => s === 'pending')).toBe(true);
    platformDown = false;
    await admin.query(`update product_events set next_attempt_at = now() + interval '3 seconds'`);
    await asleep();
    await until('entregue', async () =>
      (await status('product_events')).every((s) => s === 'delivered'),
    );
    expect(platform.map((p) => p.type)).toContain('account.provision');
  });

  it('reconciliação com o banco dormindo: acorda, corrige sem escrever na Stripe, avisa e volta a dormir', async () => {
    const calls: string[] = [];
    let remote = subscription('active');
    const stripe: StripeApi = {
      livemode: false,
      get: (path) => {
        calls.push(`GET ${path}`);
        return Promise.resolve({
          data: path === '/v1/subscriptions' ? [remote] : [],
          has_more: false,
        });
      },
      post: (path) => (calls.push(`POST ${path}`), Promise.reject(new Error('escrita'))),
      del: (path) => (calls.push(`DELETE ${path}`), Promise.reject(new Error('escrita'))),
    };
    const core = await boot({ stripe, every: { reconcile: 4_500 } });
    const T = nowS() - 100;
    await core.webhook(event('customer.subscription.created', subscription('active'), T));
    await core.webhook(event('checkout.session.completed', checkout(user), T + 1));
    await until('direitos', async () => (await grants()).join() === ACTIVE.join());
    // O webhook do cancelamento nunca chegou. Só a reconciliação sabe.
    remote = subscription('canceled', { canceled_at: nowS() });
    await asleep();
    platform = [];
    await until('corrigido', async () => (await grants()).every((g) => g.endsWith(':expired')));
    await until('plataforma avisada em seguida', () =>
      platform.some((p) => p.type === 'entitlements.update'),
    );
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
    await asleep();
    expect(core.errors).toEqual([]);
  });
});
