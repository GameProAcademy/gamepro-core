/**
 * Bancada isolada: PostgreSQL local, servidor de e-mail de mentira e Stripe de mentira. Nada sai da máquina.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type AddressInfo, type Server, type Socket, connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { Db } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';
import { createPgDb } from '../src/db/pg.js';

const given = process.env.TEST_POSTGRES_URL;
if (!given || !/@(localhost|127\.0\.0\.1)[:/]/.test(given))
  throw new Error('TEST_POSTGRES_URL precisa apontar para um PostgreSQL local');
export const PG_URL: string = given;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`não aconteceu a tempo: ${what}`);
    await sleep(25);
  }
}
const listen = (s: Server) =>
  new Promise<number>((ok) =>
    s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)),
  );

/** Banco zerado e migrado. A conexão é direta: serve para preparar e conferir sem passar pelo "Neon". */
export async function freshDb(): Promise<Db> {
  const db = createPgDb(PG_URL, { ssl: false });
  await db.exec('drop schema public cascade; create schema public');
  await migrate(db, fileURLToPath(new URL('../../../db/migrations', import.meta.url)));
  return db;
}

/**
 * Imita o que o Neon faz com o banco: após `idleMs` sem tráfego, derruba as conexões e dorme; a conexão
 * seguinte espera `coldMs` enquanto ele acorda. Conta quanto tempo ficou ligado.
 */
export async function sleepyPostgres(idleMs: number, coldMs: number) {
  const target = new URL(PG_URL);
  const sockets = new Set<Socket>();
  const s = { asleep: false, sleeps: 0, wakes: 0, queriesAt: [] as number[], onMs: 0 };
  let last = Date.now();
  let since = Date.now();
  let waking: Promise<void> | null = null;
  const wake = () => {
    if (!s.asleep) return Promise.resolve();
    waking ??= sleep(coldMs).then(() => {
      s.asleep = false;
      s.wakes++;
      since = last = Date.now();
      waking = null;
    });
    return waking;
  };
  const server = createServer((client) => {
    sockets.add(client);
    client.on('error', () => undefined);
    client.on('close', () => sockets.delete(client));
    client.pause();
    void wake().then(() => {
      const up = connect(Number(target.port || 5432), target.hostname);
      sockets.add(up);
      up.on('error', () => client.destroy());
      up.on('close', () => (sockets.delete(up), client.destroy()));
      client.on('close', () => up.destroy());
      client.on('data', (b) => {
        // Fechar a conexão ("X") não é uso do banco.
        if (b[0] !== 0x58) {
          last = Date.now();
          s.queriesAt.push(last);
        }
        up.write(b);
      });
      up.pipe(client);
      client.resume();
    });
  });
  const port = await listen(server);
  const timer = setInterval(() => {
    if (s.asleep || waking || Date.now() - last < idleMs) return;
    s.asleep = true;
    s.sleeps++;
    s.onMs += Date.now() - since;
    for (const x of sockets) x.destroy();
  }, 10);
  const url = new URL(PG_URL);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return {
    state: s,
    url: url.toString(),
    /** Derruba tudo no meio do que estiver acontecendo. */
    cut: () => sockets.forEach((x) => x.destroy()),
    close: () => {
      clearInterval(timer);
      sockets.forEach((x) => x.destroy());
      server.close();
    },
  };
}

/** Servidor SMTP que aceita tudo e guarda os destinatários. `fail` recusa as próximas mensagens. */
export async function fakeSmtp() {
  const s = { got: [] as { to: string; body: string }[], fail: 0 };
  const server = createServer((c) => {
    let data = false;
    let to = '';
    let body = '';
    let pending = '';
    c.on('error', () => undefined);
    c.write('220 teste\r\n');
    c.on('data', (b) => {
      pending += b.toString();
      for (let i = pending.indexOf('\r\n'); i >= 0; i = pending.indexOf('\r\n')) {
        const line = pending.slice(0, i);
        pending = pending.slice(i + 2);
        if (data) {
          if (line === '.') {
            data = false;
            if (s.fail > 0) {
              s.fail--;
              c.write('451 tente depois\r\n');
            } else {
              s.got.push({ to, body });
              c.write('250 ok\r\n');
            }
          } else body += `${line}\n`;
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'RCPT') to = /<([^>]+)>/.exec(line)?.[1] ?? '';
        if (cmd === 'DATA') {
          data = true;
          body = '';
          c.write('354 pode mandar\r\n');
        } else if (cmd === 'QUIT') c.end('221 tchau\r\n');
        else c.write('250 ok\r\n');
      }
    });
  });
  const port = await listen(server);
  return { ...s, state: s, url: `smtp://127.0.0.1:${port}`, close: () => server.close() };
}

export const newKey = () => randomBytes(32).toString('base64');
