import nodemailer from 'nodemailer';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import type { TemplateName } from './templates.js';
import { renderEmail } from './templates.js';

export interface MailConfig {
  /** `outbox`: grava e não envia (staging sem provedor). `smtp`: envia pelo SMTP configurado. */
  transport: 'outbox' | 'smtp';
  smtpUrl?: string;
  from?: string;
}

export interface Sender {
  send(msg: { to: string; subject: string; html: string; text: string }): Promise<void>;
}

export function createSender(cfg: MailConfig): Sender | null {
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
    vars: { name?: string; url?: string };
  },
): Promise<void> {
  const rendered = renderEmail(msg.template, msg.locale, msg.vars);
  await db.query(
    `insert into email_outbox (user_id, to_address, template, locale, subject, html, text_body, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      msg.userId,
      msg.to,
      msg.template,
      msg.locale,
      rendered.subject,
      rendered.html,
      rendered.text,
      cfg.transport === 'smtp' ? 'pending' : 'held',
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
