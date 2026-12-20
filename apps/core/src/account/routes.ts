import type Provider from 'oidc-provider';
import { globalLogout } from '../identity/global-logout.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { normalizeEmail } from '../identity/users.js';
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN } from '../identity/passwords.js';
import { consumeToken, issueToken, tokenIsUsable } from '../identity/tokens.js';
import type { MessageKey } from '../i18n/messages.js';
import { resolveLocale, t } from '../i18n/messages.js';
import {
  alertBox,
  authPage,
  escapeHtml,
  passwordFields,
  primaryButton,
  statePage,
} from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import type { MailConfig } from '../mail/outbox.js';
import { enqueueEmail } from '../mail/outbox.js';
import { formatDate } from '../mail/templates.js';

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

function localeOf(req: FastifyRequest): Locale {
  const q = (req.query as { lang?: unknown } | undefined)?.lang;
  return resolveLocale(typeof q === 'string' ? q : undefined, req.headers['accept-language']);
}

function html(reply: FastifyReply, code: number, body: string) {
  return reply.code(code).type('text/html').header('cache-control', 'no-store').send(body);
}

/** Envia um e-mail de verificação para o e-mail primário (usado no cadastro e no reenvio). */
export async function sendVerificationEmail(
  db: Db,
  mail: MailConfig,
  issuer: string,
  user: { id: string; email: string; displayName: string; locale: Locale },
  ip?: string | null,
): Promise<void> {
  const token = await issueToken(db, user.id, 'email_verify', ip);
  if (!token) return;
  const url = `${issuer}/account/verify-email?token=${token}&lang=${encodeURIComponent(user.locale)}`;
  await enqueueEmail(db, mail, {
    userId: user.id,
    to: user.email,
    template: 'verify_email',
    locale: user.locale,
    vars: { name: user.displayName, url },
  });
}

import { returnTargetFor } from '../interaction/return-to.js';

export function registerAccountRoutes(
  app: FastifyInstance,
  db: Db,
  opts: { issuer: string; mail: MailConfig; forgotRateLimit: number; provider?: Provider },
): void {
  const tr = (l: Locale, k: MessageKey) => escapeHtml(t(l, k));

  // ── Verificação de e-mail ────────────────────────────────────────────────
  // GET só mostra um botão: scanners de link em e-mail não consomem o token sozinhos.
  app.get('/account/verify-email', async (req, reply) => {
    const locale = localeOf(req);
    const parsed = tokenSchema.safeParse((req.query as { token?: unknown }).token);
    if (!parsed.success || !(await tokenIsUsable(db, parsed.data, 'email_verify'))) {
      return html(
        reply,
        400,
        statePage({
          locale,
          kind: 'error',
          heading: t(locale, 'verifyTitle'),
          lead: t(locale, 'tokenInvalid'),
        }),
      );
    }
    return html(
      reply,
      200,
      authPage({
        locale,
        title: t(locale, 'verifyTitle'),
        panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr(locale, 'verifyTitle')}</h2><p>${tr(locale, 'verifyLead')}</p></div>
<form method="post" action="/account/verify-email?lang=${encodeURIComponent(locale)}">
<input type="hidden" name="token" value="${escapeHtml(parsed.data)}">
${primaryButton(t(locale, 'verifySubmit'))}
</form>`,
      }),
    );
  });

  app.post(
    '/account/verify-email',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const locale = localeOf(req);
      const parsed = tokenSchema.safeParse((req.body as { token?: unknown } | undefined)?.token);
      const userId = parsed.success ? await consumeToken(db, parsed.data, 'email_verify') : null;
      if (!userId) {
        return html(
          reply,
          400,
          statePage({
            locale,
            kind: 'error',
            heading: t(locale, 'verifyTitle'),
            lead: t(locale, 'tokenInvalid'),
          }),
        );
      }
      await db.query(
        'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
        [userId],
      );
      await audit(db, {
        actorUserId: userId,
        actorType: 'user',
        action: 'account.email_verified',
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });
      return html(
        reply,
        200,
        statePage({
          locale,
          kind: 'success',
          heading: t(locale, 'verifyDone'),
          lead: t(locale, 'verifyDoneLead'),
          returnTo: await returnTargetFor(db, req),
        }),
      );
    },
  );

  // ── Recuperação de senha ─────────────────────────────────────────────────
  function forgotForm(locale: Locale, notice = ''): string {
    return authPage({
      locale,
      title: t(locale, 'forgotTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr(locale, 'forgotTitle')}</h2><p>${tr(locale, 'forgotLead')}</p></div>${notice}
<form method="post" action="/account/password/forgot?lang=${encodeURIComponent(locale)}" novalidate>
<div class="field"><label for="email">${tr(locale, 'email')}</label>
<input id="email" name="email" type="email" autocomplete="email" required maxlength="254"></div>
${primaryButton(t(locale, 'forgotSubmit'))}
</form>`,
    });
  }

  app.get('/account/password/forgot', async (req, reply) =>
    html(reply, 200, forgotForm(localeOf(req))),
  );

  app.post(
    '/account/password/forgot',
    { config: { rateLimit: { max: opts.forgotRateLimit, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const locale = localeOf(req);
      const email = z
        .string()
        .max(254)
        .safeParse((req.body as { email?: unknown } | undefined)?.email);
      if (email.success && email.data.includes('@')) {
        const user = await one<{
          id: string;
          email: string;
          preferred_locale: Locale;
          status: string;
        }>(
          db,
          `select u.id, e.email, p.preferred_locale, u.status from user_emails e
             join users u on u.id = e.user_id join user_profiles p on p.user_id = u.id
            where e.email_normalized = $1 and e.is_primary`,
          [normalizeEmail(email.data)],
        );
        if (user && user.status === 'active') {
          const token = await issueToken(db, user.id, 'password_reset', req.ip);
          if (token) {
            const url = `${opts.issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(user.preferred_locale)}`;
            await enqueueEmail(db, opts.mail, {
              userId: user.id,
              to: user.email,
              template: 'password_reset',
              locale: user.preferred_locale,
              vars: { url },
            });
          }
          await audit(db, {
            actorUserId: user.id,
            actorType: 'user',
            action: 'account.password_reset_requested',
            outcome: token ? 'success' : 'denied',
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            metadata: token ? {} : { reason: 'hourly_limit' },
          });
        }
      }
      // Resposta idêntica exista ou não a conta (anti-enumeração).
      return html(reply, 200, forgotForm(locale, alertBox('success', t(locale, 'forgotSent'))));
    },
  );

  function resetForm(locale: Locale, token: string, error?: MessageKey): string {
    return authPage({
      locale,
      title: t(locale, 'resetTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr(locale, 'resetTitle')}</h2><p>${tr(locale, 'resetLead')}</p></div>${error ? alertBox('error', t(locale, error)) : ''}
<form method="post" action="/account/password/reset?lang=${encodeURIComponent(locale)}" novalidate>
<input type="hidden" name="token" value="${escapeHtml(token)}">
${passwordFields(locale, 'newPassword')}
${primaryButton(t(locale, 'resetSubmit'))}
</form>`,
    });
  }

  function invalidLink(reply: FastifyReply, locale: Locale) {
    return html(
      reply,
      400,
      statePage({
        locale,
        kind: 'error',
        heading: t(locale, 'resetTitle'),
        lead: t(locale, 'tokenInvalid'),
        actions: `<a class="btn" href="/account/password/forgot?lang=${encodeURIComponent(locale)}">${tr(locale, 'requestNewLink')}</a>`,
      }),
    );
  }

  app.get('/account/password/reset', async (req, reply) => {
    const locale = localeOf(req);
    const parsed = tokenSchema.safeParse((req.query as { token?: unknown }).token);
    if (!parsed.success || !(await tokenIsUsable(db, parsed.data, 'password_reset'))) {
      return invalidLink(reply, locale);
    }
    return html(reply, 200, resetForm(locale, parsed.data));
  });

  app.post(
    '/account/password/reset',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const locale = localeOf(req);
      const body = (req.body ?? {}) as {
        token?: unknown;
        password?: unknown;
        passwordConfirm?: unknown;
      };
      const token = tokenSchema.safeParse(body.token);
      if (!token.success) return invalidLink(reply, locale);
      const password = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX).safeParse(body.password);
      const mismatch =
        password.success &&
        typeof body.passwordConfirm === 'string' &&
        body.passwordConfirm !== password.data;
      if (!password.success || mismatch) {
        // Senha fraca não consome o token: o usuário corrige e tenta de novo.
        if (!(await tokenIsUsable(db, token.data, 'password_reset')))
          return invalidLink(reply, locale);
        return html(
          reply,
          422,
          resetForm(locale, token.data, mismatch ? 'passwordMismatch' : 'invalidForm'),
        );
      }
      const passwordHash = await hashPassword(password.data);
      const userId = await consumeToken(db, token.data, 'password_reset');
      if (!userId) return invalidLink(reply, locale);
      // Senha nova: avisa os produtos (back-channel logout) antes de apagar as sessões.
      if (opts.provider) await globalLogout(opts.provider, db, userId);
      const user = await db.transaction(async (tx) => {
        await tx.query(
          // Upsert: a conta criada após uma compra ainda não tem senha (define a primeira por este link).
          `insert into credentials (user_id, password_hash) values ($1, $2)
           on conflict (user_id) do update set password_hash = excluded.password_hash, updated_at = now()`,
          [userId, passwordHash],
        );
        // Encerra todas as sessões, grants e tokens OIDC da conta (inclusive nos apps conectados).
        await tx.query(`delete from oidc_payloads where payload->>'accountId' = $1`, [userId]);
        // Quem recebeu o link no e-mail provou posse do endereço.
        await tx.query(
          'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
          [userId],
        );
        return one<{ email: string; preferred_locale: Locale }>(
          tx,
          `select e.email, p.preferred_locale from user_emails e join user_profiles p using (user_id)
            where e.user_id = $1 and e.is_primary`,
          [userId],
        );
      });
      if (user) {
        await enqueueEmail(db, opts.mail, {
          userId,
          to: user.email,
          template: 'password_changed',
          locale: user.preferred_locale,
          vars: { date: formatDate(new Date(), user.preferred_locale), issuer: opts.issuer },
        });
      }
      await audit(db, {
        actorUserId: userId,
        actorType: 'user',
        action: 'account.password_reset',
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { sessions_revoked: true },
      });
      return html(
        reply,
        200,
        statePage({
          locale,
          kind: 'success',
          heading: t(locale, 'resetDone'),
          lead: t(locale, 'resetDoneLead'),
          // Quem veio de uma plataforma volta para ela e entra com a senha nova.
          returnTo: await returnTargetFor(db, req),
        }),
      );
    },
  );
}
