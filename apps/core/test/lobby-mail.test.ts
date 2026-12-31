/**
 * Pedido do dono de 31/12/2026: toda conta tem o Lobby, recebe as boas-vindas dele, e quem só usa o que é grátis
 * recebe um convite diferente para o Passe a cada 4 dias, enquanto quiser receber.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  firstName,
  readUnsubscribe,
  sendLobbyWelcomes,
  sendPassInvites,
  unsubscribeToken,
} from '../src/billing/lobby-mail.js';
import type { BillingContext } from '../src/billing/notify.js';
import { grantRole } from '../src/billing/rbac.js';
import { createClient } from '../src/identity/clients.js';
import { provisionFreeProducts } from '../src/identity/platform-accounts.js';
import { issueToken, tokenIsUsable } from '../src/identity/tokens.js';
import { LOCALES } from '../src/identity/users.js';
import { nextDueAt } from '../src/jobs.js';
import { inviteTemplate, PASS_INVITES } from '../src/mail/lobby-templates.js';
import { renderEmail } from '../src/mail/templates.js';
import {
  Browser,
  REDIRECT,
  authorizeUrl,
  location,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

const DAY = 86_400_000;
let h: Harness;
let lobby: Server;
let ctx: BillingContext;
const users: Record<string, string> = {};
const id = (name: string) => users[name] ?? '';

const sent = (userId: string, like: string) =>
  h.db.query<{ template: string; html: string; next_attempt_at: string; created_at: string }>(
    `select template, html, next_attempt_at, created_at from email_outbox where user_id = $1 and template like $2 order by created_at`,
    [userId, like],
  );
const consent = (userId: string, granted: boolean) =>
  h.db.query(
    `insert into user_consents (user_id, kind, version, granted) values ($1, 'marketing', 'v', $2)`,
    [userId, granted],
  );
const age = (userId: string, days: number) =>
  h.db.query(`update users set created_at = now() - $2::int * interval '1 day' where id = $1`, [
    userId,
    days,
  ]);

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid' });
  ctx = {
    issuer: h.base,
    mail: { transport: 'outbox' },
    legacyCustomerEmails: false,
    linkKeys: [h.env.COOKIE_KEYS],
  };
  lobby = createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"result":"created"}');
  });
  await new Promise<void>((r) => lobby.listen(0, '127.0.0.1', r));
  await seedPublicClient(h);
  await createClient(
    h.db,
    h.box,
    {
      clientId: 'gamepro-lobby-web',
      applicationKey: 'lobby',
      name: 'GamePro Lobby',
      type: 'public',
      redirectUris: [REDIRECT],
      postLogoutRedirectUris: ['http://localhost:5173/'],
    },
    { allowLoopback: true },
  );
  await h.db.query(
    `update oauth_clients set events_uri = $1, initiate_login_uri = 'https://lobby.test/auth/login' where client_id = 'gamepro-lobby-web'`,
    [`http://127.0.0.1:${(lobby.address() as AddressInfo).port}/events`],
  );
  await h.db.query(
    `update billing_applications set launch_status = 'enabled', default_access = true, pricing = 'free' where app_key = 'lobby'`,
  );
  for (const n of ['livre', 'passe', 'semaceite', 'admin', 'barrado'])
    users[n] = await seedUser(h, `${n}@example.com`);
  await grantRole(h.db, id('admin'), 'super_admin', null);
  for (const n of ['livre', 'passe', 'admin']) await consent(id(n), true);
  await h.db.query(
    `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, starts_at)
     values ($1, 'cs2pro', 'all_access', 'manual', 't', 'active', now())`,
    [id('passe')],
  );
  await h.db.query(
    `insert into user_app_access (user_id, app_key, allowed, reason, set_by) values ($1, 'lobby', false, 't', $2)`,
    [id('barrado'), id('admin')],
  );
});
afterAll(async () => {
  lobby.close();
  await h?.close();
});

describe('todo mundo no Lobby', () => {
  it('cada conta ativa ganha o Lobby uma vez; quem o admin tirou, não; produto pago não entra nisso', async () => {
    expect(await provisionFreeProducts(h.db)).toBe(4);
    expect(await provisionFreeProducts(h.db)).toBe(0);
    await h.core.deliverPlatformEvents();
    const rows = await h.db.query<{ user_id: string; app_key: string; status: string }>(
      'select user_id, app_key, status from user_product_accounts',
    );
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.app_key === 'lobby' && r.status === 'active')).toBe(true);
    expect(rows.some((r) => r.user_id === users.barrado)).toBe(false);
  });

  it('boas-vindas uma vez só, menos para a equipe; conta nova espera um dia; não mata o link do Passe', async () => {
    await age(id('livre'), 30);
    const pass = await issueToken(h.db, id('livre'), 'welcome_login');
    expect(await sendLobbyWelcomes(h.db, ctx)).toBe(3);
    expect(await sendLobbyWelcomes(h.db, ctx)).toBe(0);
    expect(await sent(id('admin'), 'lobby_welcome')).toHaveLength(0);
    expect(await tokenIsUsable(h.db, pass ?? '', 'welcome_login')).toBe(true);
    const wait = async (u: string) => {
      const [m] = await sent(u, 'lobby_welcome');
      return (new Date(m?.next_attempt_at ?? 0).getTime() - Date.now()) / DAY;
    };
    expect(await wait(id('livre'))).toBeLessThan(0.01);
    expect(await wait(id('passe'))).toBeGreaterThan(0.9);
  });

  it('o botão entra direto no Lobby; usado ou vencido, cai no login de lá', async () => {
    const [mail] = await sent(id('livre'), 'lobby_welcome');
    const path = (/href="[^"]*(\/welcome\?[^"]+)"/.exec(mail?.html ?? '')?.[1] ?? '').replaceAll(
      '&amp;',
      '&',
    );
    const b = new Browser(h.base);
    const page = await (await b.request(path)).text();
    const action = (/action="([^"]+)"/.exec(page)?.[1] ?? '').replaceAll('&amp;', '&');
    const token = new URL(path, h.base).searchParams.get('token') ?? '';
    const res = await b.post(action, { token });
    expect(location(res)).toBe('https://lobby.test/auth/login');
    const start = await b.request(
      authorizeUrl({
        client_id: 'gamepro-lobby-web',
        code_challenge: pkcePair().challenge,
        state: 's',
      }),
    );
    let loc = location(start);
    for (let i = 0; i < 8 && !loc.startsWith(REDIRECT); i++) loc = location(await b.request(loc));
    expect(new URL(loc).searchParams.get('code')).toBeTruthy();
    expect(location(await new Browser(h.base).request(path))).toBe('https://lobby.test/auth/login');
  });

  it('o mesmo link não abre sessão começando por um produto pago', async () => {
    const token = await issueToken(h.db, id('livre'), 'welcome_login');
    const b = new Browser(h.base);
    await b.post(`/welcome?app=cs2pro`, { token: token ?? '' });
    const start = await b.request(
      authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
    );
    expect((await b.request(location(start))).status).toBe(200);
    expect(await tokenIsUsable(h.db, token ?? '', 'welcome_login')).toBe(true);
  });
});

describe('convites do Passe', () => {
  it('só quem usa de graça e aceitou novidades; um a cada 4 dias, todos diferentes, e acabam', async () => {
    await age(id('livre'), 3);
    await age(id('passe'), 30);
    await age(id('semaceite'), 30);
    await age(id('admin'), 30);
    expect(await sendPassInvites(h.db, ctx)).toBe(0);
    // O banco acorda na hora do convite, sem ninguém visitar o site.
    const due = await nextDueAt(h.db, true);
    expect(due?.getTime() ?? Infinity).toBeLessThanOrEqual(Date.now() + DAY + 60_000);

    await age(id('livre'), 4);
    for (let i = 1; i <= PASS_INVITES; i++) {
      expect(await sendPassInvites(h.db, ctx)).toBe(1);
      expect(await sendPassInvites(h.db, ctx)).toBe(0);
      await h.db.query(
        `update email_outbox set created_at = created_at - interval '4 days' where template like 'pass%'`,
      );
    }
    expect(await sendPassInvites(h.db, ctx)).toBe(0);
    const mails = await sent(id('livre'), 'pass%');
    expect(new Set(mails.map((m) => m.template)).size).toBe(PASS_INVITES);
    for (const n of ['passe', 'semaceite', 'admin'])
      expect(await sent(id(n), 'pass%'), n).toHaveLength(0);
  });

  it('descadastro: abrir o link não muda nada, confirmar para; link falso não serve', async () => {
    await h.db.query(`delete from email_outbox where template like 'pass%'`);
    expect(await sendPassInvites(h.db, ctx)).toBe(1);
    const [mail] = await sent(id('livre'), 'pass%');
    const path = (
      /href="[^"]*(\/unsubscribe\?[^"]+)"/.exec(mail?.html ?? '')?.[1] ?? ''
    ).replaceAll('&amp;', '&');
    const b = new Browser(h.base);
    expect((await b.request(path)).status).toBe(200);
    const granted = async () =>
      (
        await h.db.query<{ granted: boolean }>(
          `select granted from user_consents where user_id = $1 and kind = 'marketing' order by id desc limit 1`,
          [id('livre')],
        )
      )[0]?.granted;
    expect(await granted()).toBe(true);
    const u = new URL(path, h.base).searchParams.get('u') ?? '';
    expect(
      (await b.post('/unsubscribe', { u: u.slice(0, -1) + (u.endsWith('A') ? 'B' : 'A') })).status,
    ).toBe(400);
    expect(await granted()).toBe(true);
    expect((await b.post('/unsubscribe', { u })).status).toBe(200);
    expect(await granted()).toBe(false);
    await h.db.query(
      `update email_outbox set created_at = created_at - interval '9 days' where template like 'pass%'`,
    );
    expect(await sendPassInvites(h.db, ctx)).toBe(0);
  });

  it('com o Pagamento Global desligado, ninguém recebe convite', async () => {
    await consent(id('livre'), true);
    expect((await h.db.query(`select 1 from users where id = $1`, [id('livre')])).length).toBe(1);
    const { resetPaymentModeCache } = await import('../src/billing/payment-mode.js');
    await h.db.query(`update billing_settings set value = '"free"' where key = 'payment_mode'`);
    resetPaymentModeCache();
    expect(await sendPassInvites(h.db, ctx)).toBe(0);
    await h.db.query(`update billing_settings set value = '"paid"' where key = 'payment_mode'`);
    resetPaymentModeCache();
    expect(await sendPassInvites(h.db, ctx)).toBe(1);
  });
});

describe('textos', () => {
  it('5 idiomas: assuntos próprios, todo convite com descadastro e link de assinar', () => {
    const vars = {
      name: 'Ana',
      url: 'https://x.test/subscribe',
      unsubscribeUrl: 'https://x.test/u',
    };
    for (const l of LOCALES) {
      const all = new Set<string>();
      for (let i = 1; i <= PASS_INVITES; i++) {
        const m = renderEmail(inviteTemplate(i), l, vars);
        all.add(m.subject);
        for (const s of [m.html, m.text]) {
          expect(s).toContain(vars.url);
          expect(s).toContain(vars.unsubscribeUrl);
          expect(s).toContain('Ana');
        }
        expect(() => renderEmail(inviteTemplate(i), l, { url: 'x' })).toThrow();
      }
      all.add(renderEmail('lobby_welcome', l, vars).subject);
      expect(all.size, l).toBe(PASS_INVITES + 1);
    }
  });
  it('primeiro nome e assinatura do link', () => {
    expect(firstName('CARLOS ROBERTO')).toBe('Carlos');
    expect(firstName('  aaron santos')).toBe('Aaron');
    expect(firstName('McFly Souza')).toBe('McFly');
    const who = '5b959b15-8e9a-4d7e-b224-47b083a6f092';
    expect(readUnsubscribe(['nova', 'velha'], unsubscribeToken('velha', who))).toBe(who);
    for (const bad of [undefined, '', who, unsubscribeToken('outra', who)])
      expect(readUnsubscribe(['nova', 'velha'], bad)).toBeNull();
  });
});
