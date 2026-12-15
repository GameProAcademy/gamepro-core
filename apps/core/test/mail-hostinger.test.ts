import { describe, expect, it } from 'vitest';
import { loadEnv, mailConfigFromEnv } from '../src/env.js';
import {
  createHostingerApiSender,
  createSender,
  drainOutbox,
  enqueueEmail,
} from '../src/mail/outbox.js';
import { createTestDb } from './pglite.js';

interface Captured {
  url: string;
  init: RequestInit;
}
function fakeFetch(status: number, body = ''): { fn: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fn = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(status === 204 ? null : body, { status }));
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const base = {
  NODE_ENV: 'production',
  ISSUER: 'https://login.example',
  DATABASE_URL: 'postgres://x',
  COOKIE_KEYS: 'a'.repeat(40),
  OIDC_JWKS: '{}',
  CLIENT_SECRET_ENCRYPTION_KEY: 'k',
};

describe('Hostinger Mail API (HTTPS, sem SMTP)', () => {
  it('envia para POST /api/v1/mailboxes/{id}/send com Bearer e JSON; 204 = aceito', async () => {
    const { fn, calls } = fakeFetch(204);
    const sender = createHostingerApiSender(
      { token: 'tok_123', mailboxId: 'AC6b0dc31cd5866897180b91432ba4', fromName: 'GamePro ID' },
      fn,
    );
    await sender.send({ to: 'a@example.com', subject: 'Olá', html: '<p>x</p>', text: 'x' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://api.mail.hostinger.com/api/v1/mailboxes/AC6b0dc31cd5866897180b91432ba4/send',
    );
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer tok_123');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      to: ['a@example.com'],
      subject: 'Olá',
      html: '<p>x</p>',
      text: 'x',
      displayName: 'GamePro ID',
    });
  });

  it('erro da API (429, 401) vira falha com o status, sem vazar o token', async () => {
    const { fn } = fakeFetch(429, '{"code":"ERR_RATE_LIMITED"}');
    const sender = createHostingerApiSender({ token: 'segredo_nao_vaza', mailboxId: 'ABC123' }, fn);
    const err = await sender
      .send({ to: 'a@example.com', subject: 's', html: 'h', text: 't' })
      .catch((e: unknown) => e);
    expect(String(err)).toContain('429');
    expect(String(err)).not.toContain('segredo_nao_vaza');
    expect(() => createHostingerApiSender({ token: 't', mailboxId: '../x' })).toThrow(/inválido/);
  });

  it('ambiente: exige token e caixa; nome do remetente vem de MAIL_FROM', () => {
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: 'hostinger_api' })).toThrow(
      /HOSTINGER_MAIL_API_TOKEN/,
    );
    const env = loadEnv({
      ...base,
      MAIL_TRANSPORT: 'hostinger_api',
      HOSTINGER_MAIL_API_TOKEN: 'tok',
      HOSTINGER_MAILBOX_ID: 'AC6b0dc31cd5866897180b91432ba4',
      MAIL_FROM: 'GamePro ID <id@gamepro.gg>',
    });
    const cfg = mailConfigFromEnv(env);
    expect(cfg).toMatchObject({
      transport: 'hostinger_api',
      fromName: 'GamePro ID',
      hostingerMailboxId: 'AC6b0dc31cd5866897180b91432ba4',
    });
    expect(createSender(cfg)).not.toBeNull();
  });

  it('fila: com hostinger_api a mensagem nasce pending e o worker marca sent e apaga o corpo', async () => {
    const db = await createTestDb();
    await enqueueEmail(
      db,
      { transport: 'hostinger_api' },
      {
        userId: null,
        to: 'x@example.com',
        template: 'password_changed',
        locale: 'pt-BR',
        vars: { name: 'X' },
      },
    );
    const { fn, calls } = fakeFetch(204);
    const sender = createHostingerApiSender({ token: 't', mailboxId: 'ABC' }, fn);
    expect(await drainOutbox(db, sender)).toBe(1);
    expect(calls).toHaveLength(1);
    const [row] = await db.query<{ status: string; html: string | null }>(
      'select status, html from email_outbox',
    );
    expect(row).toEqual({ status: 'sent', html: null });
    await db.close();
  });
});
