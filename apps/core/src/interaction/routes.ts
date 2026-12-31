import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import type { InteractionResults } from 'oidc-provider';
import { clearWelcomeCookie, readWelcomeCookie, welcomeCookie } from './welcome.js';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import {
  authenticate,
  findUserByEmail,
  findUserById,
  GAME_NICK,
  maskEmail,
  LOCALES,
  registerFaceitUser,
  registerUser,
  registrationSchema,
} from '../identity/users.js';
import { audit } from '../lib/audit.js';
import {
  consumeFaceitState,
  consumeFaceitTicket,
  createFaceitState,
  faceitAccountOf,
  pendingFaceit,
  linkFaceit,
  linkPendingFaceit,
  resolveFaceitState,
  type FaceitClient,
} from '../identity/faceit.js';
import type { LegacyVerifier } from '../identity/legacy-auth.js';
import { appAccessFor } from '../identity/app-access.js';
import { accessEndedReason, accessEndedText, paidAccessBlocked } from '../billing/access-gate.js';
import {
  createMfaChallenge,
  MFA_CODE_TTL_MINUTES,
  signInUserForInteraction,
  verifyMfaChallenge,
} from '../identity/mfa.js';
import { consumeToken, issueToken, peekToken } from '../identity/tokens.js';
import { enqueueEmail } from '../mail/outbox.js';
import { sendVerificationEmail } from '../account/routes.js';
import type { MailConfig } from '../mail/outbox.js';
import { isCountry } from '../i18n/countries.js';
import { countryOfIp } from '../lib/geoip.js';
import { resolveLocale, t } from '../i18n/messages.js';
import type { MessageKey } from '../i18n/messages.js';
import {
  alertBox,
  authPage,
  countryField,
  escapeHtml,
  nameFields,
  passwordFields,
  passwordInput,
  primaryButton,
  statePage,
  termsCheck,
} from './html.js';
import { faceitMark } from '../ui/art.js';
import { clearReturnCookie, returnCookie, returnTargetFor } from './return-to.js';
import { getPaymentMode, paymentModeText } from '../billing/payment-mode.js';
import { readUnsubscribe, unsubscribe } from '../billing/lobby-mail.js';
import { freeSignupAllowed } from '../billing/product-pricing.js';
import { ACCOUNT_CLIENT_ID } from '../account/panel.js';

type Interaction = Awaited<ReturnType<Provider['interactionDetails']>>;
type Mode = 'login' | 'register';
/** Produto que pediu o login: nome na tela e se o cadastro sem compra está aberto para ele. */
interface AppView {
  name: string;
  key: string;
  signupOpen: boolean;
}

const loginSchema = z.object({ email: z.string().max(254), password: z.string().max(256) });
const uidParams = z.object({ uid: z.string().regex(/^[\w-]{10,64}$/) });

function renderForm(
  uid: string,
  locale: Locale,
  app: AppView,
  mode: Mode,
  error?: MessageKey,
  email = '',
  country?: string,
  faceit = false,
): string {
  const paid = !app.signupOpen;
  const tr = (k: MessageKey, v?: Record<string, string>) => escapeHtml(t(locale, k, v));
  const err = error ? alertBox('error', t(locale, error)) : '';
  const base = `/interaction/${encodeURIComponent(uid)}`;
  const pm = (k: Parameters<typeof paymentModeText>[1]) => escapeHtml(paymentModeText(locale, k));
  const subscribe = `/subscribe?lang=${encodeURIComponent(locale)}`;
  if (mode === 'register' && paid) {
    // Pagamento global ligado: conta nova só pelo Passe GamePro (o servidor também recusa o POST).
    return authPage({
      locale,
      title: paymentModeText(locale, 'closedTitle'),
      panel: `<div class="panel-head" data-registration-closed><span class="eyebrow">GamePro ID</span><h2>${pm('closedTitle')}</h2>
       <p>${pm('closedBody')}</p></div>${err}
       <a class="btn" href="${subscribe}">${pm('subscribeCta')}</a>
       <a class="btn btn-ghost" href="${base}">${pm('signInCta')}</a>`,
    });
  }
  const emailField = `<div class="field"><label for="email">${tr('email')}</label>
    <input id="email" name="email" type="email" autocomplete="email" required maxlength="254" value="${escapeHtml(email)}"></div>`;
  if (mode === 'register') {
    return authPage({
      locale,
      title: t(locale, 'registerTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('registerTitle')}</h2>
       <p>${tr('signInLead', { app: app.name })}</p></div>${err}
       <form method="post" action="${base}/register" novalidate>
         ${nameFields(locale)}
         ${emailField}
         ${passwordFields(locale)}
         <input type="hidden" name="locale" value="${escapeHtml(locale)}">
         ${countryField(locale, country)}
         <label class="check"><input type="checkbox" name="marketing" value="on" checked> <span>${tr('marketingOptIn')}</span></label>
         ${termsCheck(locale)}
         ${primaryButton(t(locale, 'createAccount'))}
       </form>
       <p class="alt">${tr('haveAccount')} <a href="${base}">${tr('signIn')}</a></p>`,
    });
  }
  return authPage({
    locale,
    title: t(locale, 'signInTitle'),
    panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('signInTitle')}</h2>
     <p>${tr('signInLead', { app: app.name })}</p></div>${err}
     <form method="post" action="${base}/login" novalidate>
       ${emailField}
       <div class="field"><label for="password">${tr('password')}</label>
       ${passwordInput(locale, { id: 'password', name: 'password', autocomplete: 'current-password', maxlength: 256 })}</div>
       ${primaryButton(t(locale, 'signIn'))}
     </form>
     <p class="alt"><a href="/account/password/forgot?lang=${encodeURIComponent(locale)}">${tr('forgotLink')}</a> · <a href="${base}/link">${tr('linkRequest')}</a></p>
     <div class="divider">${tr('noAccount')}</div>
     ${
       paid
         ? `<a class="btn btn-ghost" href="${subscribe}" data-subscribe-cta>${pm('subscribeCta')}</a>`
         : `<a class="btn btn-ghost" href="${base}?mode=register">${tr('createAccount')}</a>`
     }
     ${faceit ? `<a class="btn btn-ghost btn-brand" href="${base}/faceit" data-faceit-login>${faceitMark()}<span>${tr('faceitSignIn')}</span></a>` : ''}
     <p class="alt"><a href="${base}/abort">${tr('cancel')}</a></p>`,
  });
}

/**
 * País sugerido no cadastro pela geolocalização do visitante: cabeçalho da Cloudflare, se houver; senão a
 * base local de IP → país (`lib/geoip.ts`). Só pré-seleciona: o usuário pode trocar.
 */
function suggestedCountry(req: FastifyRequest): string | undefined {
  const raw = req.headers['cf-ipcountry'];
  const code = typeof raw === 'string' ? raw.toUpperCase() : countryOfIp(req.ip);
  return isCountry(code) ? code : undefined;
}

export function registerInteractionRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  limits: {
    loginRateLimit: number;
    issuer: string;
    mail: MailConfig;
    mfaKey: Buffer;
    linkRateLimit: number;
    legacy?: LegacyVerifier;
    /** Entrar com FACEIT (só quando FACEIT_CLIENT_ID/SECRET existem). */
    faceit?: FaceitClient;
    /** Cookies `Secure` em produção. */
    production?: boolean;
    /** Avisos às plataformas (cria a conta em cada uma no cadastro). */
    platformEvent?: (userId: string, type: 'account.provision', appKey?: string) => Promise<void>;
    /** Chaves do link de descadastro. */
    linkKeys?: string[];
  },
): void {
  const form = (
    uid: string,
    locale: Locale,
    view: AppView,
    mode: Mode,
    error?: MessageKey,
    email = '',
    country?: string,
  ) => renderForm(uid, locale, view, mode, error, email, country, Boolean(limits.faceit));
  /**
   * Tela de login vencida, já usada ou de outra aba (ex.: segundo clique em "Entrar"). Se o login
   * começou numa plataforma, volta para ela e recomeça sozinho.
   */
  async function expired(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
    const locale = resolveLocale(req.headers['accept-language']);
    return reply
      .code(400)
      .type('text/html')
      .send(
        statePage({
          locale,
          kind: 'info',
          heading: t(locale, 'errorTitle'),
          lead: t(locale, 'sessionExpired'),
          returnTo: await returnTargetFor(db, req),
        }),
      );
  }

  async function load(req: FastifyRequest, reply: FastifyReply): Promise<Interaction | null> {
    try {
      return await provider.interactionDetails(req.raw, reply.raw);
    } catch {
      await expired(req, reply);
      return null;
    }
  }

  function localeOf(req: FastifyRequest, interaction: Interaction): Locale {
    const ui = interaction.params.ui_locales;
    return resolveLocale(typeof ui === 'string' ? ui : undefined, req.headers['accept-language']);
  }

  async function appOf(interaction: Interaction): Promise<AppView> {
    const client = await provider.Client.find(String(interaction.params.client_id));
    const key = String(client?.metadata().gamepro_application ?? '');
    return {
      name: client?.clientName ?? 'GamePro',
      key,
      signupOpen: await freeSignupAllowed(db, key),
    };
  }

  /** Produto grátis e aberto onde o link de boas-vindas pode entrar direto (pelo client ou pela chave do produto). */
  async function freeAppLogin(
    clientId?: string,
    appKey?: unknown,
  ): Promise<{ key: string; url: string } | null> {
    if (!clientId && typeof appKey !== 'string') return null;
    const [row] = await db.query<{ key: string; url: string }>(
      `select a.app_key as key, c.initiate_login_uri as url
         from oauth_clients c join billing_applications a on a.app_key = c.application_key
        where c.status = 'active' and c.first_party and c.initiate_login_uri is not null
          and a.pricing = 'free' and a.launch_status = 'enabled' and a.default_access
          and (c.client_id = $1 or a.app_key = $2) order by c.client_id limit 1`,
      [clientId ?? null, typeof appKey === 'string' ? appKey : null],
    );
    return row ?? null;
  }

  /** Aviso de conta nova: no modo pago, o cadastro grátis só cria conta no produto gratuito que o pediu. */
  async function provisionAfterSignup(userId: string, view: AppView) {
    const only = (await getPaymentMode(db)) === 'paid' ? view.key : undefined;
    await limits.platformEvent?.(userId, 'account.provision', only).catch(() => undefined);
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
    // Acesso por produto (ADR-0012): sem acesso, o app recebe access_denied e nenhum code.
    const appKey = String(client.metadata().gamepro_application ?? '');
    const access = await appAccessFor(db, accountId, appKey);
    if (!access.allowed) {
      await audit(db, {
        actorUserId: accountId,
        actorType: 'user',
        action: 'auth.app_access',
        targetType: 'application',
        targetId: appKey,
        outcome: 'denied',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { client_id: clientId, source: access.source },
      });
      return finish(req, reply, {
        error: 'access_denied',
        error_description: 'product access not enabled for this account',
      });
    }
    // Pagamento Global ligado e sem Passe vigente para este produto (fim da carência, cancelamento, liberação
    // encerrada ou conta sem plano): nenhum code; a pessoa vê o motivo e segue para a página de planos.
    // A sessão do GamePro ID fica aberta, então a compra em /subscribe fica na conta dela.
    if (await paidAccessBlocked(db, accountId, appKey)) {
      const reason = await accessEndedReason(db, accountId);
      await audit(db, {
        actorUserId: accountId,
        actorType: 'user',
        action: 'auth.paid_access',
        targetType: 'application',
        targetId: appKey,
        outcome: 'denied',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { client_id: clientId, reason },
      });
      const ui = interaction.params.ui_locales;
      const user = await findUserById(db, accountId);
      const locale = resolveLocale(
        typeof ui === 'string' ? ui : undefined,
        user?.preferred_locale,
        req.headers['accept-language'],
      );
      const txt = accessEndedText(locale, reason);
      const url = `/subscribe?lang=${encodeURIComponent(locale)}&from=${encodeURIComponent(appKey)}`;
      return reply
        .code(200)
        .type('text/html')
        .header('cache-control', 'no-store')
        .send(
          statePage({
            locale,
            kind: 'info',
            heading: txt.heading,
            lead: txt.lead,
            actions: `<p class="hint" role="status" data-access-ended="${reason}">${escapeHtml(txt.redirect)}</p><div class="state-actions"><a class="btn" href="${escapeHtml(url)}" data-subscribe-redirect>${escapeHtml(txt.cta)}</a></div>`,
            redirect: { url, seconds: 8 },
          }),
        );
    }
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
    // Login da plataforma concluído: não há mais para onde "voltar".
    if (clientId !== ACCOUNT_CLIENT_ID) {
      reply.header('set-cookie', clearReturnCookie(limits.production ?? false));
    }
    return finish(req, reply, { consent: interaction.grantId ? {} : { grantId } });
  }

  app.get('/interaction/:uid', async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    if (interaction.uid !== uid) return expired(req, reply);
    if (interaction.prompt.name === 'consent') {
      return grantFirstPartyConsent(req, reply, interaction);
    }
    // Link de boas-vindas após a compra (/welcome): o navegador que confirmou o link traz o cookie; o token
    // de uso único é consumido aqui e a pessoa entra no painel da própria conta.
    const welcome = readWelcomeCookie(req.headers.cookie);
    if (
      welcome &&
      interaction.prompt.name === 'login' &&
      (String(interaction.params.client_id ?? '') === ACCOUNT_CLIENT_ID ||
        (await freeAppLogin(String(interaction.params.client_id ?? ''))) !== null)
    ) {
      reply.header('set-cookie', clearWelcomeCookie(limits.production ?? false));
      const userId = await consumeToken(db, welcome, 'welcome_login');
      const user = userId ? await findUserById(db, userId) : undefined;
      if (user && user.status === 'active' && !user.mfa_email_enabled) {
        await db.query(
          'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
          [user.id],
        );
        await audit(db, {
          actorUserId: user.id,
          actorType: 'user',
          action: 'auth.welcome_link_used',
          outcome: 'success',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
        });
        return finish(req, reply, {
          login: { accountId: user.id, remember: true, amr: ['email'] },
        });
      }
      await audit(db, {
        actorUserId: userId ?? null,
        actorType: 'user',
        action: 'auth.welcome_link_used',
        outcome: 'denied',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { reason: userId ? 'account_state' : 'token_invalid' },
      });
    }
    const mode: Mode = (req.query as { mode?: string }).mode === 'register' ? 'register' : 'login';
    const view = await appOf(interaction);
    // Login pedido por uma plataforma: guarda qual, para voltar a ela se o caminho se perder.
    const clientId = String(interaction.params.client_id ?? '');
    if (clientId && clientId !== ACCOUNT_CLIENT_ID) {
      reply.header('set-cookie', returnCookie(clientId, limits.production ?? false));
    }
    // Modo pago (menos nos produtos gratuitos): conta nova nasce no checkout, então o cadastro vai direto para os planos, sem tela no meio.
    if (mode === 'register' && !view.signupOpen) {
      return reply
        .header('cache-control', 'no-store')
        .redirect(`/subscribe?lang=${encodeURIComponent(localeOf(req, interaction))}`, 303);
    }
    return reply
      .type('text/html')
      .send(
        form(uid, localeOf(req, interaction), view, mode, undefined, '', suggestedCountry(req)),
      );
  });

  const strict = { config: { rateLimit: { max: limits.loginRateLimit, timeWindow: '1 minute' } } };

  app.post('/interaction/:uid/login', strict, async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
      return expired(req, reply);
    }
    const locale = localeOf(req, interaction);
    const parsed = loginSchema.safeParse(req.body);
    const email = parsed.success ? parsed.data.email : '';
    const result = parsed.success
      ? await authenticate(db, parsed.data.email, parsed.data.password, limits.legacy)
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
      metadata: result.ok
        ? { mfa_required: result.user.mfa_email_enabled }
        : { reason: result.reason },
    });
    if (!result.ok) {
      const key: MessageKey =
        result.reason === 'account_unavailable' ? 'accountUnavailable' : 'invalidCredentials';
      return reply
        .code(401)
        .type('text/html')
        .send(form(uid, locale, await appOf(interaction), 'login', key, email));
    }
    await linkPendingAfterSignIn(req, uid, result.user.id);
    if (result.user.mfa_email_enabled) {
      const sent = await sendSignInCode(
        result.user.id,
        result.user.email,
        result.user.preferred_locale,
        uid,
      );
      if (!sent) {
        return reply
          .code(429)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'login', 'mfaTooMany', email));
      }
      return reply.redirect(`/interaction/${encodeURIComponent(uid)}/mfa`, 303);
    }
    return finish(req, reply, {
      login: { accountId: result.user.id, remember: true, amr: ['pwd'] },
    });
  });

  async function sendSignInCode(
    userId: string,
    email: string,
    userLocale: Locale,
    uid: string,
  ): Promise<boolean> {
    const code = await createMfaChallenge(db, limits.mfaKey, userId, 'sign_in', uid);
    if (!code) return false;
    await enqueueEmail(db, limits.mail, {
      userId,
      to: email,
      template: 'mfa_code',
      locale: userLocale,
      vars: { code, purpose: 'sign_in', minutes: MFA_CODE_TTL_MINUTES, issuer: limits.issuer },
    });
    await audit(db, {
      actorUserId: userId,
      actorType: 'user',
      action: 'auth.mfa_code_sent',
      outcome: 'success',
    });
    return true;
  }

  function mfaForm(
    uid: string,
    locale: Locale,
    email: string,
    notice?: { kind: 'error' | 'success'; key: MessageKey },
  ): string {
    const tr = (k: MessageKey, v?: Record<string, string>) => escapeHtml(t(locale, k, v));
    const base = `/interaction/${encodeURIComponent(uid)}`;
    return authPage({
      locale,
      title: t(locale, 'mfaTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('mfaTitle')}</h2>
       <p>${tr('mfaLead', { email: maskEmail(email) })}</p></div>${notice ? alertBox(notice.kind, t(locale, notice.key)) : ''}
       <form method="post" action="${base}/mfa" novalidate>
         <div class="field"><label for="code">${tr('mfaCode')}</label>
         <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required class="code-input"></div>
         ${primaryButton(t(locale, 'mfaSubmit'))}
       </form>
       <form method="post" action="${base}/mfa/resend"><button class="btn btn-ghost" type="submit">${tr('mfaResend')}</button></form>
       <p class="alt"><a href="${base}/abort">${tr('cancel')}</a></p>`,
    });
  }

  async function mfaContext(req: FastifyRequest, reply: FastifyReply) {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return null;
    if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
      reply.code(400).send();
      return null;
    }
    const userId = await signInUserForInteraction(db, uid);
    if (!userId) {
      reply.redirect(`/interaction/${encodeURIComponent(uid)}`, 303);
      return null;
    }
    const user = await findUserById(db, userId);
    if (!user || user.status !== 'active') {
      reply.redirect(`/interaction/${encodeURIComponent(uid)}`, 303);
      return null;
    }
    return { uid, interaction, user, locale: localeOf(req, interaction) };
  }

  app.get('/interaction/:uid/mfa', async (req, reply) => {
    const c = await mfaContext(req, reply);
    if (!c) return reply;
    return reply.type('text/html').send(mfaForm(c.uid, c.locale, c.user.email));
  });

  app.post('/interaction/:uid/mfa', strict, async (req, reply) => {
    const c = await mfaContext(req, reply);
    if (!c) return reply;
    const code = z
      .string()
      .max(16)
      .safeParse((req.body as { code?: unknown } | undefined)?.code);
    const result = code.success
      ? await verifyMfaChallenge(
          db,
          limits.mfaKey,
          { userId: c.user.id, purpose: 'sign_in', interactionUid: c.uid },
          code.data,
        )
      : 'invalid';
    await audit(db, {
      actorUserId: c.user.id,
      actorType: 'user',
      action: 'auth.mfa_verify',
      outcome: result === 'ok' ? 'success' : 'failure',
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      metadata: result === 'ok' ? {} : { reason: result },
    });
    if (result === 'ok') {
      return finish(req, reply, {
        login: { accountId: c.user.id, remember: true, amr: ['pwd', 'otp'] },
      });
    }
    return reply
      .code(401)
      .type('text/html')
      .send(
        mfaForm(c.uid, c.locale, c.user.email, {
          kind: 'error',
          key: result === 'locked' ? 'mfaLocked' : 'mfaInvalid',
        }),
      );
  });

  app.post(
    '/interaction/:uid/mfa/resend',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const c = await mfaContext(req, reply);
      if (!c) return reply;
      const sent = await sendSignInCode(c.user.id, c.user.email, c.user.preferred_locale, c.uid);
      return reply
        .code(sent ? 200 : 429)
        .type('text/html')
        .send(
          mfaForm(
            c.uid,
            c.locale,
            c.user.email,
            sent ? { kind: 'success', key: 'mfaResent' } : { kind: 'error', key: 'mfaTooMany' },
          ),
        );
    },
  );

  // ── Link de acesso por e-mail (autologin) ──────────────────────────────────
  // Preso à interação OIDC (cookie de interação com path /interaction/<uid>): só funciona no navegador que
  // pediu. Contas com MFA não recebem link (o link provaria só o e-mail, um fator).
  function linkForm(
    uid: string,
    locale: Locale,
    notice?: { kind: 'error' | 'success'; key: MessageKey },
  ): string {
    const tr = (k: MessageKey) => escapeHtml(t(locale, k));
    const base = `/interaction/${encodeURIComponent(uid)}`;
    return authPage({
      locale,
      title: t(locale, 'linkTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${tr('linkTitle')}</h2><p>${tr('linkLead')}</p></div>
       ${notice ? alertBox(notice.kind, t(locale, notice.key)) : ''}
       <form method="post" action="${base}/link" novalidate>
         <div class="field"><label for="email">${tr('email')}</label>
         <input id="email" name="email" type="email" autocomplete="email" required maxlength="254"></div>
         ${primaryButton(t(locale, 'linkSubmit'))}
       </form>
       <p class="alt"><a href="${base}">${tr('signIn')}</a></p>`,
    });
  }

  app.get('/interaction/:uid/link', async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const interaction = await load(req, reply);
    if (!interaction) return reply;
    if (interaction.uid !== uid || interaction.prompt.name !== 'login') return expired(req, reply);
    return reply.type('text/html').send(linkForm(uid, localeOf(req, interaction)));
  });

  app.post(
    '/interaction/:uid/link',
    { config: { rateLimit: { max: limits.linkRateLimit, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login')
        return expired(req, reply);
      const locale = localeOf(req, interaction);
      const email = z
        .email()
        .max(254)
        .safeParse((req.body as { email?: unknown } | undefined)?.email);
      if (email.success) {
        const user = await findUserByEmail(db, email.data);
        if (user && user.status === 'active' && !user.mfa_email_enabled) {
          const token = await issueToken(db, user.id, 'login_link', req.ip, uid);
          if (token) {
            const url = `${limits.issuer}/interaction/${encodeURIComponent(uid)}/link/confirm?token=${token}`;
            await enqueueEmail(db, limits.mail, {
              userId: user.id,
              to: user.email,
              template: 'login_link',
              locale: user.preferred_locale,
              vars: { url },
            });
          }
          await audit(db, {
            actorUserId: user.id,
            actorType: 'user',
            action: 'auth.login_link_requested',
            outcome: token ? 'success' : 'denied',
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
          });
        }
      }
      // Resposta idêntica exista ou não a conta (anti-enumeração).
      return reply
        .type('text/html')
        .send(linkForm(uid, locale, { kind: 'success', key: 'linkSent' }));
    },
  );

  function linkError(reply: FastifyReply, locale: Locale, key: MessageKey) {
    return reply
      .code(400)
      .type('text/html')
      .send(
        statePage({
          locale,
          kind: 'error',
          heading: t(locale, 'linkConfirmTitle'),
          lead: t(locale, key),
        }),
      );
  }

  // ── Link de boas-vindas (e-mail após a compra) ──────────────────────────────────────────────────────
  // GET não consome (scanners de link em e-mail). O POST confere o token, prende-o a este navegador por um
  // cookie curto (HttpOnly, só /interaction) e abre o login do painel, que consome o token uma única vez.
  app.get('/welcome', async (req, reply) => {
    const locale = resolveLocale(
      req.headers['accept-language'],
      (req.query as { lang?: string }).lang,
    );
    const raw = z
      .string()
      .max(64)
      .safeParse((req.query as { token?: unknown }).token);
    const peek = raw.success ? await peekToken(db, raw.data, 'welcome_login') : null;
    const app = await freeAppLogin(undefined, (req.query as { app?: unknown }).app);
    // Link do Lobby vencido ou já usado: o login de lá resolve (entra sozinho se a sessão ainda estiver aberta).
    if (!peek && app) return reply.header('cache-control', 'no-store').redirect(app.url, 303);
    if (!peek) return linkError(reply, locale, 'tokenInvalid');
    return reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        authPage({
          locale,
          title: t(locale, 'linkConfirmTitle'),
          panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${escapeHtml(t(locale, 'linkConfirmTitle'))}</h2><p>${escapeHtml(t(locale, 'linkConfirmLead'))}</p></div>
         <form method="post" action="/welcome?lang=${encodeURIComponent(locale)}${app ? `&amp;app=${encodeURIComponent(app.key)}` : ''}">
         <input type="hidden" name="token" value="${escapeHtml(raw.success ? raw.data : '')}">
         ${primaryButton(t(locale, 'linkConfirmSubmit'))}</form>`,
        }),
      );
  });

  app.post('/welcome', strict, async (req, reply) => {
    const locale = resolveLocale(
      req.headers['accept-language'],
      (req.query as { lang?: string }).lang,
    );
    const raw = z
      .string()
      .max(64)
      .safeParse((req.body as { token?: unknown } | undefined)?.token);
    const peek = raw.success ? await peekToken(db, raw.data, 'welcome_login') : null;
    if (!peek || !raw.success) return linkError(reply, locale, 'tokenInvalid');
    const app = await freeAppLogin(undefined, (req.query as { app?: unknown }).app);
    return reply
      .header('set-cookie', welcomeCookie(raw.data, limits.production ?? false))
      .redirect(app?.url ?? `/account/login?lang=${encodeURIComponent(locale)}`, 303);
  });

  // ── Descadastro dos convites ────────────────────────────────────────────────────────────────────────
  // GET não muda nada (scanner de link em e-mail). Não pede login: o link é assinado e só serve para isto.
  app.get('/unsubscribe', async (req, reply) => {
    const q = req.query as { u?: unknown; lang?: string };
    const locale = resolveLocale(req.headers['accept-language'], q.lang);
    if (!readUnsubscribe(limits.linkKeys ?? [], q.u))
      return linkError(reply, locale, 'tokenInvalid');
    return reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        statePage({
          locale,
          kind: 'info',
          heading: t(locale, 'unsubscribeTitle'),
          lead: t(locale, 'unsubscribeLead'),
          actions: `<form method="post" action="/unsubscribe?lang=${encodeURIComponent(locale)}"><input type="hidden" name="u" value="${escapeHtml(String(q.u))}">${primaryButton(t(locale, 'unsubscribeSubmit'))}</form>`,
        }),
      );
  });
  app.post('/unsubscribe', strict, async (req, reply) => {
    const locale = resolveLocale(
      req.headers['accept-language'],
      (req.query as { lang?: string }).lang,
    );
    const userId = readUnsubscribe(
      limits.linkKeys ?? [],
      (req.body as { u?: unknown } | undefined)?.u,
    );
    if (!userId) return linkError(reply, locale, 'tokenInvalid');
    await unsubscribe(db, userId);
    return reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        statePage({
          locale,
          kind: 'success',
          heading: t(locale, 'unsubscribeDone'),
          lead: t(locale, 'unsubscribeDoneLead'),
        }),
      );
  });

  app.get('/interaction/:uid/link/confirm', async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const locale = resolveLocale(req.headers['accept-language']);
    const raw = z
      .string()
      .max(64)
      .safeParse((req.query as { token?: unknown }).token);
    const peek = raw.success ? await peekToken(db, raw.data, 'login_link') : null;
    if (!peek || peek.context !== uid) return linkError(reply, locale, 'tokenInvalid');
    // GET não consome (scanners de link em e-mail).
    return reply.type('text/html').send(
      authPage({
        locale,
        title: t(locale, 'linkConfirmTitle'),
        panel: `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h2>${escapeHtml(t(locale, 'linkConfirmTitle'))}</h2><p>${escapeHtml(t(locale, 'linkConfirmLead'))}</p></div>
         <form method="post" action="/interaction/${encodeURIComponent(uid)}/link/confirm">
         <input type="hidden" name="token" value="${escapeHtml(raw.success ? raw.data : '')}">
         ${primaryButton(t(locale, 'linkConfirmSubmit'))}</form>`,
      }),
    );
  });

  app.post('/interaction/:uid/link/confirm', strict, async (req, reply) => {
    const { uid } = uidParams.parse(req.params);
    const raw = z
      .string()
      .max(64)
      .safeParse((req.body as { token?: unknown } | undefined)?.token);
    const interaction: Interaction | null = await provider
      .interactionDetails(req.raw, reply.raw)
      .catch(() => null);
    const locale = interaction
      ? localeOf(req, interaction)
      : resolveLocale(req.headers['accept-language']);
    const peek = raw.success ? await peekToken(db, raw.data, 'login_link') : null;
    if (!peek || peek.context !== uid) return linkError(reply, locale, 'tokenInvalid');
    // Navegador diferente do que pediu o link: não consome, não entra.
    if (!interaction || interaction.uid !== uid || interaction.prompt.name !== 'login') {
      await audit(db, {
        actorUserId: peek.userId,
        actorType: 'user',
        action: 'auth.login_link_used',
        outcome: 'denied',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { reason: 'browser_mismatch' },
      });
      return linkError(reply, locale, 'linkWrongBrowser');
    }
    const userId = raw.success ? await consumeToken(db, raw.data, 'login_link', uid) : null;
    const user = userId ? await findUserById(db, userId) : undefined;
    if (!user || user.status !== 'active' || user.mfa_email_enabled)
      return linkError(reply, locale, 'tokenInvalid');
    // Quem abriu o link provou posse do e-mail.
    await db.query(
      'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
      [user.id],
    );
    await audit(db, {
      actorUserId: user.id,
      actorType: 'user',
      action: 'auth.login_link_used',
      outcome: 'success',
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return finish(req, reply, { login: { accountId: user.id, remember: true, amr: ['email'] } });
  });

  app.post(
    '/interaction/:uid/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return expired(req, reply);
      }
      const locale = localeOf(req, interaction);
      // Pagamento global ligado: cadastro público direto fechado (não depende da tela).
      const view = await appOf(interaction);
      if (!view.signupOpen) {
        await audit(db, {
          actorUserId: null,
          actorType: 'user',
          action: 'auth.register',
          outcome: 'denied',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          metadata: { reason: 'payment_mode_paid' },
        });
        return reply
          .code(403)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'register'));
      }
      const parsed = registrationSchema.safeParse(req.body);
      const confirm = (req.body as { passwordConfirm?: unknown } | undefined)?.passwordConfirm;
      const mismatch =
        parsed.success && typeof confirm === 'string' && confirm !== parsed.data.password;
      const body = (req.body ?? {}) as { terms?: unknown; marketing?: unknown };
      // Os Termos são condição para criar a conta; as novidades por e-mail nunca são.
      const termsAccepted = body.terms === 'on';
      if (!parsed.success || mismatch || !termsAccepted) {
        const email = (req.body as { email?: unknown } | undefined)?.email;
        return reply
          .code(422)
          .type('text/html')
          .send(
            form(
              uid,
              locale,
              await appOf(interaction),
              'register',
              mismatch
                ? 'passwordMismatch'
                : !termsAccepted && parsed.success
                  ? 'termsRequired'
                  : 'invalidForm',
              typeof email === 'string' ? email.slice(0, 254) : '',
              suggestedCountry(req),
            ),
          );
      }
      const result = await registerUser(
        db,
        {
          ...parsed.data,
          country: isCountry(parsed.data.country) ? parsed.data.country : undefined,
        },
        { terms: true, marketing: body.marketing === 'on' },
      );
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
            form(
              uid,
              locale,
              await appOf(interaction),
              'register',
              'registrationFailed',
              parsed.data.email,
            ),
          );
      }
      await linkPendingAfterSignIn(req, uid, result.userId);
      // Conta nas plataformas já no cadastro (Insights, Academy…), sem e-mail.
      await provisionAfterSignup(result.userId, view);
      return finish(req, reply, {
        login: { accountId: result.userId, remember: true, amr: ['pwd'] },
      });
    },
  );

  /** Pode unir a FACEIT (e-mail confirmado) a esta conta sem pedir a senha? Ver salvaguardas acima. */
  async function faceitMergeAllowed(user: {
    id: string;
    status: string;
    mfa_email_enabled: boolean;
  }) {
    if (user.status !== 'active' || user.mfa_email_enabled) return false;
    const [row] = await db.query<{ staff: boolean; faceit: boolean }>(
      `select exists (select 1 from admin_role_assignments r where r.user_id = $1 and r.revoked_at is null) as staff,
              exists (select 1 from user_external_identities x where x.user_id = $1 and x.provider = 'faceit') as faceit`,
      [user.id],
    );
    return !row?.staff && !row?.faceit;
  }

  /** Liga a conta FACEIT provada nesta mesma interação à conta que acabou de entrar. */
  async function linkPendingAfterSignIn(req: FastifyRequest, uid: string, userId: string) {
    if (!limits.faceit) return;
    const linked = await linkPendingFaceit(db, uid, userId);
    if (!linked) return;
    await audit(db, {
      actorUserId: userId,
      actorType: 'user',
      action: 'auth.faceit_link',
      outcome: linked === 'linked' || linked === 'already' ? 'success' : 'failure',
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      metadata: { result: linked, via: 'sign_in' },
    });
  }

  app.get(
    '/interaction/:uid/faceit',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      if (!limits.faceit) return reply.code(404).send();
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return expired(req, reply);
      }
      const { state, codeChallenge } = await createFaceitState(db, {
        purpose: 'login',
        interactionUid: uid,
      });
      return reply.redirect(limits.faceit.authorizeUrl(state, codeChallenge), 303);
    },
  );

  app.get(
    '/interaction/:uid/faceit/complete',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      if (!limits.faceit) return reply.code(404).send();
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return expired(req, reply);
      }
      const locale = localeOf(req, interaction);
      const ticket = String((req.query as { t?: unknown }).t ?? '');
      const proven = ticket ? await consumeFaceitTicket(db, uid, ticket) : null;
      if (!proven) {
        return reply
          .code(400)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'login', 'faceitFailed'));
      }
      const accountId = await faceitAccountOf(db, proven.subject);
      const user = accountId ? await findUserById(db, accountId) : undefined;
      await audit(db, {
        actorUserId: user?.id ?? null,
        actorType: 'user',
        action: 'auth.login',
        targetType: 'oauth_client',
        targetId: String(interaction.params.client_id),
        outcome: user && user.status === 'active' ? 'success' : 'failure',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { method: 'faceit', linked: Boolean(user) },
      });
      if (!user) {
        // Conta FACEIT provada, mas ainda sem GamePro ID ligado.
        const pending = await pendingFaceit(db, uid);
        const existing = pending?.email ? await findUserByEmail(db, pending.email) : undefined;
        const emailTaken = Boolean(existing);
        // Decisão do dono (20/12/2026): e-mail CONFIRMADO pela FACEIT igual ao de um GamePro ID → a FACEIT
        // é ligada a essa conta e a pessoa entra; continua podendo entrar com senha ou FACEIT.
        // Salvaguardas: não une conta da equipe (admin), conta com verificação em duas etapas, conta
        // inativa ou que já tem outra FACEIT — nesses casos a pessoa entra com a senha e a ligação é
        // feita no final, como antes.
        if (pending?.emailVerified && existing && (await faceitMergeAllowed(existing))) {
          const linked = await linkPendingFaceit(db, uid, existing.id);
          await audit(db, {
            actorUserId: existing.id,
            actorType: 'user',
            action: 'auth.faceit_link',
            outcome: linked === 'linked' ? 'success' : 'failure',
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            metadata: { result: linked, via: 'verified_email', faceit: pending.subject },
          });
          if (linked === 'linked') {
            return finish(req, reply, {
              login: { accountId: existing.id, remember: true, amr: ['faceit'] },
            });
          }
        }
        if (pending?.email && pending.emailVerified && !emailTaken) {
          // Pagamento global ligado: sem conta nova pela FACEIT (a conta nasce no checkout; a FACEIT é
          // ligada depois, pelo fluxo atual). Modo gratuito: tela curta "Criar conta com FACEIT".
          if (!(await appOf(interaction)).signupOpen) {
            return reply
              .type('text/html')
              .send(form(uid, locale, await appOf(interaction), 'register'));
          }
          return reply.type('text/html').send(faceitRegisterForm(uid, locale, pending, req));
        }
        // E-mail já usado por um GamePro ID (nunca une por e-mail) ou não confirmado: a pessoa entra
        // (ou cria a conta pelo formulário) e a ligação é feita no final, nesta mesma interação.
        return reply
          .type('text/html')
          .send(
            form(
              uid,
              locale,
              await appOf(interaction),
              'login',
              emailTaken ? 'faceitEmailExists' : 'faceitNotLinked',
            ),
          );
      }
      if (user.status !== 'active') {
        return reply
          .code(403)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'login', 'accountUnavailable'));
      }
      if (user.mfa_email_enabled) {
        const sent = await sendSignInCode(user.id, user.email, user.preferred_locale, uid);
        if (!sent) {
          return reply
            .code(429)
            .type('text/html')
            .send(form(uid, locale, await appOf(interaction), 'login', 'mfaTooMany'));
        }
        return reply.redirect(`/interaction/${encodeURIComponent(uid)}/mfa`, 303);
      }
      return finish(req, reply, { login: { accountId: user.id, remember: true, amr: ['faceit'] } });
    },
  );

  function faceitRegisterForm(
    uid: string,
    locale: Locale,
    pending: { nickname: string | null; email: string | null },
    req: FastifyRequest,
    error?: MessageKey,
  ): string {
    const tr = (k: MessageKey, v?: Record<string, string>) => escapeHtml(t(locale, k, v));
    const base = `/interaction/${encodeURIComponent(uid)}`;
    return authPage({
      locale,
      title: t(locale, 'faceitRegisterTitle'),
      panel: `<div class="panel-head"><span class="eyebrow">GamePro ID · FACEIT</span><h2>${tr('faceitRegisterTitle')}</h2>
       <p>${tr('faceitRegisterLead', { email: maskEmail(pending.email ?? '') })}</p></div>${error ? alertBox('error', t(locale, error)) : ''}
       <form method="post" action="${base}/faceit/register" novalidate data-faceit-register>
         ${nameFields(locale, { nick: pending.nickname })}
         <input type="hidden" name="locale" value="${escapeHtml(locale)}">
         ${countryField(locale, suggestedCountry(req))}
         <label class="check"><input type="checkbox" name="marketing" value="on" checked> <span>${tr('marketingOptIn')}</span></label>
         ${termsCheck(locale)}
         ${primaryButton(t(locale, 'createAccount'))}
       </form>
       <p class="alt">${tr('haveAccount')} <a href="${base}">${tr('signIn')}</a></p>`,
    });
  }

  const faceitRegisterSchema = z.object({
    displayName: z.string().trim().min(1).max(80),
    gameNick: GAME_NICK,
    locale: z.enum(LOCALES),
    country: z.preprocess(
      (v) => (v === '' || v === null ? undefined : v),
      z
        .string()
        .regex(/^[A-Z]{2}$/)
        .optional(),
    ),
    terms: z.literal('on'),
    marketing: z.literal('on').optional(),
  });

  app.post(
    '/interaction/:uid/faceit/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { uid } = uidParams.parse(req.params);
      if (!limits.faceit) return reply.code(404).send();
      const interaction = await load(req, reply);
      if (!interaction) return reply;
      if (interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return expired(req, reply);
      }
      const locale = localeOf(req, interaction);
      const view = await appOf(interaction);
      if (!view.signupOpen) {
        await audit(db, {
          actorUserId: null,
          actorType: 'user',
          action: 'auth.register',
          outcome: 'denied',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          metadata: { reason: 'payment_mode_paid', via: 'faceit' },
        });
        return reply
          .code(403)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'register'));
      }
      const pending = await pendingFaceit(db, uid);
      if (!pending?.email || !pending.emailVerified) {
        return reply
          .code(400)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'login', 'faceitFailed'));
      }
      const parsed = faceitRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        const termsMissing = (req.body as { terms?: unknown } | undefined)?.terms !== 'on';
        return reply
          .code(422)
          .type('text/html')
          .send(
            faceitRegisterForm(
              uid,
              locale,
              pending,
              req,
              termsMissing ? 'termsRequired' : 'invalidForm',
            ),
          );
      }
      const result = await registerFaceitUser(db, {
        email: pending.email,
        displayName: parsed.data.displayName,
        gameNick: parsed.data.gameNick,
        locale: parsed.data.locale,
        country: isCountry(parsed.data.country) ? parsed.data.country : undefined,
        marketing: parsed.data.marketing === 'on',
      });
      await audit(db, {
        actorUserId: result.ok ? result.userId : null,
        actorType: 'user',
        action: 'auth.register',
        outcome: result.ok ? 'success' : 'failure',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { method: 'faceit' },
      });
      if (!result.ok) {
        // O e-mail passou a ser de outro GamePro ID neste meio-tempo: nunca une; pede para entrar.
        return reply
          .code(409)
          .type('text/html')
          .send(form(uid, locale, await appOf(interaction), 'login', 'faceitEmailExists'));
      }
      await linkPendingAfterSignIn(req, uid, result.userId);
      await provisionAfterSignup(result.userId, view);
      return finish(req, reply, {
        login: { accountId: result.userId, remember: true, amr: ['faceit'] },
      });
    },
  );

  // Volta da FACEIT (endereço registrado no client "GamePro ID" da FACEIT).
  app.get(
    '/auth/faceit/callback',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!limits.faceit) return reply.code(404).send();
      const q = req.query as { code?: unknown; state?: unknown };
      const state = typeof q.state === 'string' ? q.state : '';
      const row = state ? await consumeFaceitState(db, state) : null;
      if (!row) return reply.redirect('/account/login', 303);
      const back =
        row.purpose === 'login'
          ? `/interaction/${encodeURIComponent(row.interaction_uid ?? '')}`
          : '/account/security';
      const code = typeof q.code === 'string' ? q.code : '';
      let profile;
      try {
        if (!code) throw new Error('no code');
        profile = await limits.faceit.profile(
          await limits.faceit.exchange(code, row.code_verifier),
        );
      } catch {
        await audit(db, {
          actorUserId: row.user_id,
          actorType: 'user',
          action: 'auth.faceit_callback',
          outcome: 'failure',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          metadata: { purpose: row.purpose },
        });
        return reply.redirect(row.purpose === 'login' ? back : `${back}?faceit=failed`, 303);
      }
      if (row.purpose === 'link') {
        // Ligar pela página Segurança: só a própria sessão que pediu.
        const ctx = provider.createContext(req.raw, reply.raw);
        const session = await provider.Session.get(ctx);
        if (!session.accountId || session.accountId !== row.user_id) {
          return reply.redirect('/account/security?faceit=failed', 303);
        }
        const result = await linkFaceit(db, row.user_id, profile.id, profile.nickname);
        await audit(db, {
          actorUserId: row.user_id,
          actorType: 'user',
          action: 'auth.faceit_link',
          outcome: result === 'linked' || result === 'already' ? 'success' : 'failure',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          metadata: { result, via: 'security' },
        });
        return reply.redirect(`/account/security?faceit=${result}`, 303);
      }
      const ticket = await resolveFaceitState(db, row.id, profile);
      return reply.redirect(`${back}/faceit/complete?t=${encodeURIComponent(ticket)}`, 303);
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
