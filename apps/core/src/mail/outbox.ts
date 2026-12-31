import nodemailer from 'nodemailer';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import type { EmailVars, TemplateName } from './templates.js';
import { renderEmail } from './templates.js';

export interface MailConfig {
  /**
   * `outbox`: grava e não envia. `smtp`: envia pelo SMTP configurado. `hostinger_api`: envia pela Mail API
   * HTTPS da Hostinger (porta 443). O Railway Hobby bloqueia SMTP de saída, e a API não depende disso.
   */
  transport: 'outbox' | 'smtp' | 'hostinger_api';
  smtpUrl?: string;
  from?: string;
  hostingerApiToken?: string;
  hostingerMailboxId?: string;
  /** Nome exibido no From (ex.: "GamePro ID"). */
  fromName?: string;
}

export const HOSTINGER_MAIL_API = 'https://api.mail.hostinger.com';

/**
 * Remetente pela Hostinger Mail API: `POST /api/v1/mailboxes/{mailboxResourceId}/send` com Bearer token; 204 =
 * aceito para entrega. O token é escopado à caixa `id@gamepro.gg` e só fica no servidor.
 */
export function createHostingerApiSender(
  cfg: { token: string; mailboxId: string; fromName?: string },
  fetchImpl: typeof fetch = fetch,
): Sender {
  if (!/^[A-Za-z0-9]+$/.test(cfg.mailboxId)) throw new Error('HOSTINGER_MAILBOX_ID inválido');
  const url = `${HOSTINGER_MAIL_API}/api/v1/mailboxes/${cfg.mailboxId}/send`;
  return {
    async send(msg) {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${cfg.token}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          to: [msg.to],
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          ...(cfg.fromName ? { displayName: cfg.fromName } : {}),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 204 || res.ok) return;
      // Corpo de erro não contém o token; ainda assim só o código e um trecho curto vão para o log.
      const body = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`Hostinger Mail API ${res.status}${body ? `: ${body}` : ''}`);
    },
  };
}

export interface Sender {
  send(msg: { to: string; subject: string; html: string; text: string }): Promise<void>;
}

export function createSender(cfg: MailConfig): Sender | null {
  if (cfg.transport === 'hostinger_api') {
    if (!cfg.hostingerApiToken || !cfg.hostingerMailboxId) {
      throw new Error('HOSTINGER_MAIL_API_TOKEN e HOSTINGER_MAILBOX_ID são obrigatórias');
    }
    return createHostingerApiSender({
      token: cfg.hostingerApiToken,
      mailboxId: cfg.hostingerMailboxId,
      fromName: cfg.fromName,
    });
  }
  if (cfg.transport !== 'smtp') return null;
  if (!cfg.smtpUrl || !cfg.from)
    throw new Error('SMTP_URL e MAIL_FROM são obrigatórias com MAIL_TRANSPORT=smtp');
  const transporter = nodemailer.createTransport(cfg.smtpUrl);
  const from = cfg.from;
  return {
    async send(msg) {
      await transporter.sendMail({ from, ...msg });
    },
  };
}

export async function enqueueEmail(
  db: Db,
  cfg: MailConfig,
  msg: {
    userId: string | null;
    to: string;
    template: TemplateName;
    locale: Locale;
    vars: EmailVars;
    /** Sai só a partir desta hora (padrão: já). */
    sendAt?: Date;
  },
): Promise<void> {
  const rendered = renderEmail(msg.template, msg.locale, msg.vars);
  await db.query(
    `insert into email_outbox (user_id, to_address, template, locale, subject, html, text_body, status, next_attempt_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now()))`,
    [
      msg.userId,
      msg.to,
      msg.template,
      msg.locale,
      rendered.subject,
      rendered.html,
      rendered.text,
      cfg.transport === 'outbox' ? 'held' : 'pending',
      msg.sendAt?.toISOString() ?? null,
    ],
  );
}

const MAX_ATTEMPTS = 5;

/**
 * Envia mensagens vencidas. `for update skip locked` evita envio duplicado com várias instâncias.
 * Após o envio o corpo é apagado (continha o link com token). Falhas: backoff exponencial até 5 tentativas.
 */
export async function drainOutbox(db: Db, sender: Sender, batch = 10): Promise<number> {
  let sent = 0;
  for (let i = 0; i < batch; i++) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx.query<{
        id: string;
        to_address: string;
        subject: string;
        html: string;
        text_body: string;
        attempts: number;
      }>(
        `select id, to_address, subject, html, text_body, attempts from email_outbox
          where status = 'pending' and next_attempt_at <= now()
          order by next_attempt_at limit 1 for update skip locked`,
      );
      if (!row) return null;
      try {
        await sender.send({
          to: row.to_address,
          subject: row.subject,
          html: row.html,
          text: row.text_body,
        });
        await tx.query(
          `update email_outbox set status = 'sent', sent_at = now(), attempts = attempts + 1,
                  html = null, text_body = null, last_error = null where id = $1`,
          [row.id],
        );
        return true;
      } catch (err) {
        const attempts = row.attempts + 1;
        await tx.query(
          `update email_outbox set attempts = $2::int, last_error = $3,
                  status = case when $2::int >= $4::int then 'failed' else 'pending' end,
                  next_attempt_at = now() + make_interval(secs => (power(2, $2::int) * 30)::int)
            where id = $1`,
          [row.id, attempts, String((err as Error).message).slice(0, 500), MAX_ATTEMPTS],
        );
        return false;
      }
    });
    if (done === null) break;
    if (done) sent++;
  }
  return sent;
}
