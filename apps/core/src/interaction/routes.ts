import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import type { InteractionResults } from 'oidc-provider';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { authenticate, LOCALES, registerUser, registrationSchema } from '../identity/users.js';
import { audit } from '../lib/audit.js';
import { sendVerificationEmail } from '../account/routes.js';
import type { MailConfig } from '../mail/outbox.js';
import { LANGUAGE_NAMES, resolveLocale, t } from '../i18n/messages.js';
import type { MessageKey } from '../i18n/messages.js';
import { alertBox, authPage, escapeHtml, primaryButton, statePage } from './html.js';

type Interaction = Awaited<ReturnType<Provider['interactionDetails']>>;
type Mode = 'login' | 'register';

const loginSchema = z.object({ email: z.string().max(254), password: z.string().max(256) });
const uidParams = z.object({ uid: z.string().regex(/^[\w-]{10,64}$/) });

function renderForm(
  uid: string,
  locale: Locale,
  appName: string,
  mode: Mode,
  error?: MessageKey,
  email = '',
): string {
  const tr = (k: MessageKey, v?: Record<string, string>) => escapeHtml(t(locale, k, v));
  const err = error ? alertBox('error', t(locale, error)) : '';
  const base = `/interaction/${encodeURIComponent(uid)}`;
  const emailField = `<div class="field"><label for="email">${tr('email')}</label>
    <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${escapeHtml(email)}"></div>`;
  if (mode === 'register') {
    const options = LOCALES.map(
      (l) =>
        `<option value="${l}"${l === locale ? ' selected' : ''}>${escapeHtml(LANGUAGE_NAMES[l])}</option>`,
    ).join('');
    return authPage({
      locale,
      title: t(locale, 'registerTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('registerTitle')}</h2>
       <p>${tr('signInLead', { app: appName })}</p></div>${err}
       <form method="post" action="${base}/register" novalidate>
         <div class="field"><label for="displayName">${tr('displayName')}</label>
         <input id="displayName" name="displayName" autocomplete="nickname" required maxlength="80"></div>
         ${emailField}
         <div class="field"><label for="password">${tr('password')}</label>
         <input id="password" name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="128" aria-describedby="pw-hint">
         <span class="hint" id="pw-hint">${tr('passwordHint')}</span></div>
         <div class="field"><label for="locale">${tr('language')}</label>
         <select id="locale" name="locale">${options}</select></div>
         ${primaryButton(t(locale, 'createAccount'))}
       </form>
       <p class="alt">${tr('haveAccount')} <a href="${base}">${tr('signIn')}</a></p>`,
    });
  }
  return authPage({
    locale,
    title: t(locale, 'signInTitle'),
    panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('signInTitle')}</h2>
     <p>${tr('signInLead', { app: appName })}</p></div>${err}
     <form method="post" action="${base}/login" novalidate>
       ${emailField}
       <div class="field"><label for="password">${tr('password')}</label>
       <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"></div>
       ${primaryButton(t(locale, 'signIn'))}
     </form>
     <p class="alt"><a href="/account/password/forgot?lang=${encodeURIComponent(locale)}">${tr('forgotLink')}</a></p>
     <div class="divider">${tr('noAccount')}</div>
     <a class="btn btn-ghost" href="${base}?mode=register">${tr('createAccount')}</a>
     <p class="alt"><a href="${base}/abort">${tr('cancel')}</a></p>`,
  });
}

export function registerInteractionRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  limits: { loginRateLimit: number; issuer: string; mail: MailConfig },
): void {
  async function load(req: FastifyRequest, reply: FastifyReply): Promise<Interaction | null> {
    try {
      return await provider.interactionDetails(req.raw, reply.raw);
    } catch {
      const locale = resolveLocale(req.headers['accept-language']);
      reply
        .code(400)
        .type('text/html')
        .send(
          statePage({
            locale,
            kind: 'info',
            heading: t(locale, 'errorTitle'),
            lead: t(locale, 'sessionExpired'),
          }),
        );
      return null;
    }
  }

  function localeOf(req: FastifyRequest, interaction: Interaction): Locale {
    const ui = interaction.params.ui_locales;
    return resolveLocale(typeof ui === 'string' ? ui : undefined, req.headers['accept-language']);
  }

  async function appName(interaction: Interaction): Promise<string> {
    const client = await provider.Client.find(String(interaction.params.client_id));
    return client?.clientName ?? 'GamePro';
  }

  async function finish(req: FastifyRequest, reply: FastifyReply, result: InteractionResults) {
    const redirectTo = await provider.interactionResult(req.raw, reply.raw, result, {
      mergeWithLastSubmission: false,
    });
    return reply.redirect(redirectTo, 303);
  }

  /** Apps GamePro são first-party: o consentimento é concedido sem tela extra. */
  async function grantFirstPartyConsent(
    req: FastifyRequest,
    reply: FastifyReply,
    interaction: Interaction,
  ) {
    const clientId = String(interaction.params.client_id);
    const client = await provider.Client.find(clientId);
    if (!client || client.metadata().gamepro_first_party !== true) {
      return finish(req, reply, {
        error: 'access_denied',
        error_description: 'third-party consent not available',
      });
    }
    const accountId = interaction.session?.accountId;
    if (!accountId) return finish(req, reply, { error: 'login_required' });
    const details = interaction.prompt.details as {
      missingOIDCScope?: string[];
      missingOIDCClaims?: string[];
    };
    const grant = interaction.grantId
      ? await provider.Grant.find(interaction.grantId)
      : new provider.Grant({ accountId, clientId });
    if (!grant) return finish(req, reply, { error: 'access_denied' });
    if (details.missingOIDCScope) grant.addOIDCScope(details.missingOIDCScope.join(' '));
    if (details.missingOIDCClaims) grant.addOIDCClaims(details.missingOIDCClaims);
    const grantId = await grant.save();
    return finish(req, reply, { consent: interaction.grantId ? {} : { grantId } });
  }

  app.get('/interaction/:uid', async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    if (interaction.uid !== uid) return reply.code(400).send();
    if (interaction.prompt.name === 'consent') {
      return grantFirstPartyConsent(req, reply, interaction);
    }
    const mode: Mode = (req.query as { mode?: string }).mode === 'register' ? 'register' : 'login';
    return reply
      .type('text/html')
      .send(renderForm(uid, localeOf(req, interaction), await appName(interaction), mode));
  });

  const strict = { config: { rateLimit: { max: limits.loginRateLimit, timeWindow: '1 minute' } } };

  app.post('/interaction/:uid/login', strict, async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
      return reply.code(400).send();
    }
    const locale = localeOf(req, interaction);
    const parsed = loginSchema.safeParse(req.body);
    const email = parsed.success ? parsed.data.email : '';
    const result = parsed.success
      ? await authenticate(db, parsed.data.email, parsed.data.password)
      : ({ ok: false, reason: 'invalid_credentials' } as const);
    await audit(db, {
      actorUserId: result.ok ? result.user.id : null,
      actorType: 'user',
      action: 'auth.login',
      targetType: 'oauth_client',
      targetId: String(interaction.params.client_id),
      outcome: result.ok ? 'success' : 'failure',
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      metadata: result.ok ? {} : { reason: result.reason },
    });
    if (!result.ok) {
      const key: MessageKey =
        result.reason === 'account_unavailable' ? 'accountUnavailable' : 'invalidCredentials';
      return reply
        .code(401)
        .type('text/html')
        .send(renderForm(uid, locale, await appName(interaction), 'login', key, email));
    }
    return finish(req, reply, { login: { accountId: result.user.id, remember: true } });
  });

  app.post(
    '/interaction/:uid/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return reply.code(400).send();
      }
      const locale = localeOf(req, interaction);
      const parsed = registrationSchema.safeParse(req.body);
      if (!parsed.success) {
        const email = (req.body as { email?: unknown } | undefined)?.email;
        return reply
          .code(422)
          .type('text/html')
          .send(
            renderForm(
              uid,
              locale,
              await appName(interaction),
              'register',
              'invalidForm',
              typeof email === 'string' ? email.slice(0, 254) : '',
            ),
          );
      }
      const result = await registerUser(db, parsed.data);
      if (result.ok) {
        await sendVerificationEmail(
          db,
          limits.mail,
          limits.issuer,
          {
            id: result.userId,
            email: parsed.data.email.trim(),
            displayName: parsed.data.displayName,
            locale: parsed.data.locale,
          },
          req.ip,
        );
      }
      await audit(db, {
        actorUserId: result.ok ? result.userId : null,
        actorType: 'user',
        action: 'auth.register',
        outcome: result.ok ? 'success' : 'failure',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });
      if (!result.ok) {
        return reply
          .code(422)
          .type('text/html')
          .send(
            renderForm(
              uid,
              locale,
              await appName(interaction),
              'register',
              'registrationFailed',
              parsed.data.email,
            ),
          );
      }
      return finish(req, reply, { login: { accountId: result.userId, remember: true } });
    },
  );

  app.get('/interaction/:uid/abort', async (req, reply) => {
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    return finish(req, reply, {
      error: 'access_denied',
      error_description: 'End-User aborted interaction',
    });
  });
}
