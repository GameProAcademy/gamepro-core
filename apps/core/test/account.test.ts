import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCALES } from '../src/identity/users.js';
import { authenticate } from '../src/identity/users.js';
import { drainOutbox, type Sender } from '../src/mail/outbox.js';
import { renderEmail, type TemplateName } from '../src/mail/templates.js';
import {
  Browser,
  PASSWORD,
  REDIRECT,
  authorizeUrl,
  location,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  tokenRequest,
  type Harness,
} from './harness.js';

let h: Harness;

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, forgotRateLimit: 1000 });
  await seedPublicClient(h);
});
afterAll(async () => {
  await h?.close();
});

interface OutboxRow {
  template: string;
  locale: string;
  status: string;
  html: string;
  text_body: string;
  to_address: string;
}

async function outboxFor(email: string, template: string): Promise<OutboxRow[]> {
  return h.db.query<OutboxRow>(
    `select template, locale, status, html, text_body, to_address from email_outbox
      where lower(to_address) = lower($1) and template = $2 order by created_at`,
    [email, template],
  );
}

function linkToken(row: OutboxRow): string {
  const m = /token=([A-Za-z0-9_-]{43})/.exec(row.text_body);
  if (!m?.[1]) throw new Error('sem token no e-mail');
  return m[1];
}

async function forgot(email: string) {
  return new Browser(h.base).post('/account/password/forgot?lang=en', { email });
}

describe('verificação de e-mail', () => {
  it('cadastro enfileira o e-mail no idioma escolhido e o link confirma uma única vez', async () => {
    const b = new Browser(h.base);
    const loc = location(
      await b.request(
        authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
      ),
    );
    const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
    await b.request(`${loc}?mode=register`);
    const reg = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Verifier',
      gameNick: 'Nick01',
      email: 'verify@example.com',
      password: 'uma-senha-bem-longa',
      locale: 'fr',
    });
    expect(reg.status).toBe(303);
    const [mail] = await outboxFor('verify@example.com', 'verify_email');
    expect(mail?.status).toBe('held');
    expect(mail?.locale).toBe('fr');
    const token = linkToken(mail as OutboxRow);

    // O banco guarda só o hash do token.
    const stored = JSON.stringify(await h.db.query('select * from one_time_tokens'));
    expect(stored).not.toContain(token);

    const page = await fetch(`${h.base}/account/verify-email?token=${token}&lang=fr`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Confirmer l&#39;e-mail');
    const before = await h.db.query<{ verified_at: string | null }>(
      `select verified_at from user_emails where email_normalized = 'verify@example.com'`,
    );
    expect(before[0]?.verified_at).toBeNull(); // GET não consome

    const ok = await new Browser(h.base).post('/account/verify-email?lang=fr', { token });
    expect(ok.status).toBe(200);
    const after = await h.db.query<{ verified_at: string | null }>(
      `select verified_at from user_emails where email_normalized = 'verify@example.com'`,
    );
    expect(after[0]?.verified_at).not.toBeNull();

    const replay = await new Browser(h.base).post('/account/verify-email', { token });
    expect(replay.status).toBe(400);
  });

  it('token malformado ou inexistente → 400 sem detalhes', async () => {
    expect((await fetch(`${h.base}/account/verify-email?token=abc`)).status).toBe(400);
    expect(
      (await new Browser(h.base).post('/account/verify-email', { token: 'x'.repeat(43) })).status,
    ).toBe(400);
  });
});

describe('recuperação de senha', () => {
  it('mesma resposta para e-mail existente e inexistente; só o existente recebe e-mail', async () => {
    await seedUser(h, 'known-reset@example.com');
    const a = await (await forgot('known-reset@example.com')).text();
    const b = await (await forgot('nobody-reset@example.com')).text();
    expect(a).toBe(b);
    expect(await outboxFor('known-reset@example.com', 'password_reset')).toHaveLength(1);
    expect(await outboxFor('nobody-reset@example.com', 'password_reset')).toHaveLength(0);
  });

  it('limite por hora: o 4º pedido não gera e-mail e a resposta não muda', async () => {
    await seedUser(h, 'spam@example.com');
    const bodies: string[] = [];
    for (let i = 0; i < 4; i++) bodies.push(await (await forgot('spam@example.com')).text());
    expect(new Set(bodies).size).toBe(1);
    expect(await outboxFor('spam@example.com', 'password_reset')).toHaveLength(3);
  });

  it('novo pedido invalida o link anterior', async () => {
    await seedUser(h, 'twice@example.com');
    await forgot('twice@example.com');
    await forgot('twice@example.com');
    const [first, second] = await outboxFor('twice@example.com', 'password_reset');
    expect(
      (await fetch(`${h.base}/account/password/reset?token=${linkToken(first as OutboxRow)}`))
        .status,
    ).toBe(400);
    expect(
      (await fetch(`${h.base}/account/password/reset?token=${linkToken(second as OutboxRow)}`))
        .status,
    ).toBe(200);
  });

  it('redefinição: senha fraca não consome; senha válida troca, revoga sessões e avisa', async () => {
    await seedUser(h, 'reset@example.com');
    // Sessão e refresh token ativos antes da troca.
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, new Browser(h.base), {
      challenge,
      email: 'reset@example.com',
    });
    const tokens = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string; access_token: string };

    await forgot('reset@example.com');
    const [mail] = await outboxFor('reset@example.com', 'password_reset');
    const token = linkToken(mail as OutboxRow);

    const weak = await new Browser(h.base).post('/account/password/reset', {
      token,
      password: 'curta',
    });
    expect(weak.status).toBe(422);
    expect((await fetch(`${h.base}/account/password/reset?token=${token}`)).status).toBe(200);

    const done = await new Browser(h.base).post('/account/password/reset', {
      token,
      password: 'nova-senha-muito-segura',
    });
    expect(done.status).toBe(200);

    expect((await authenticate(h.db, 'reset@example.com', PASSWORD)).ok).toBe(false);
    expect((await authenticate(h.db, 'reset@example.com', 'nova-senha-muito-segura')).ok).toBe(
      true,
    );

    const refresh = await tokenRequest(h, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: 'cs2pro-web',
    });
    expect(refresh.status).toBe(400);
    const ui = await fetch(`${h.base}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    expect(ui.status).toBe(401);

    expect(await outboxFor('reset@example.com', 'password_changed')).toHaveLength(1);
    const replay = await new Browser(h.base).post('/account/password/reset', {
      token,
      password: 'outra-senha-muito-segura',
    });
    expect(replay.status).toBe(400);
  });

  it('dois envios simultâneos do mesmo link: só um vence', async () => {
    await seedUser(h, 'race@example.com');
    await forgot('race@example.com');
    const [mail] = await outboxFor('race@example.com', 'password_reset');
    const token = linkToken(mail as OutboxRow);
    const results = await Promise.all(
      [1, 2, 3].map((i) =>
        new Browser(h.base).post('/account/password/reset', {
          token,
          password: `senha-concorrente-${i}-xx`,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400]);
  });

  it('link expirado é recusado', async () => {
    await seedUser(h, 'expired@example.com');
    await forgot('expired@example.com');
    const [mail] = await outboxFor('expired@example.com', 'password_reset');
    await h.db.query(
      `update one_time_tokens set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
        where user_id = (select user_id from user_emails where email_normalized = 'expired@example.com')`,
    );
    expect(
      (await fetch(`${h.base}/account/password/reset?token=${linkToken(mail as OutboxRow)}`))
        .status,
    ).toBe(400);
  });

  it('tela de login oferece o link de recuperação no idioma', async () => {
    const b = new Browser(h.base);
    const loc = location(
      await b.request(
        authorizeUrl({
          client_id: 'cs2pro-web',
          code_challenge: pkcePair().challenge,
          ui_locales: 'es',
        }),
      ),
    );
    const html = await (await b.request(loc)).text();
    expect(html).toContain('/account/password/forgot?lang=es');
    expect(html).toContain('¿Olvidaste tu contraseña?');
  });
});

describe('e-mails transacionais', () => {
  it('todos os modelos existem nos 5 idiomas e escapam dados do usuário', () => {
    const names: TemplateName[] = ['verify_email', 'password_reset', 'password_changed'];
    for (const n of names) {
      for (const l of LOCALES) {
        const r = renderEmail(n, l, {
          name: '<script>x</script>',
          url: 'https://id.example/x?token=abc',
        });
        expect(r.subject.length).toBeGreaterThan(5);
        expect(r.html).toContain('alt="GamePro HUB ID"');
        expect(r.html).toContain(`lang="${l}"`);
        expect(r.html).not.toContain('<script>x</script>');
        // Única imagem permitida: a logo HUB ID servida pelo próprio Core (decisão do dono, 15/12/2026).
        expect(r.html.match(/<img/gi)?.length).toBe(1);
        expect([...r.html.matchAll(/src="([^"]*)"/g)].map((m) => m[1])).toEqual([
          'https://id.gamepro.gg/assets/email/gamepro-hub-id-logo-v1.png',
        ]);
      }
    }
  });

  it('worker envia, apaga o corpo e faz backoff em falhas até marcar failed', async () => {
    const db = h.db;
    await db.query(
      `insert into email_outbox (to_address, template, locale, subject, html, text_body, status)
       values ('ok@example.com', 'password_changed', 'en', 's', '<p>secret-link</p>', 'secret-link', 'pending'),
              ('bad@example.com', 'password_changed', 'en', 's', '<p>x</p>', 'x', 'pending')`,
    );
    const sent: string[] = [];
    const sender: Sender = {
      async send(m) {
        if (m.to === 'bad@example.com') throw new Error('smtp 421');
        sent.push(m.to);
      },
    };
    expect(await drainOutbox(db, sender)).toBe(1);
    expect(sent).toEqual(['ok@example.com']);
    const [ok] = await db.query<{ status: string; html: string | null }>(
      `select status, html from email_outbox where to_address = 'ok@example.com'`,
    );
    expect(ok).toEqual({ status: 'sent', html: null });
    for (let i = 0; i < 5; i++) {
      await db.query(
        `update email_outbox set next_attempt_at = now() where to_address = 'bad@example.com'`,
      );
      await drainOutbox(db, sender);
    }
    const [bad] = await db.query<{ status: string; attempts: number; last_error: string }>(
      `select status, attempts, last_error from email_outbox where to_address = 'bad@example.com'`,
    );
    expect(bad).toEqual({ status: 'failed', attempts: 5, last_error: 'smtp 421' });
  });
});
