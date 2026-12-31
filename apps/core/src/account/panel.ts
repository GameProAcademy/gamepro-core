import { productLogout } from '../identity/global-logout.js';
import {
  listPlatformAccounts,
  type PlatformAccount,
  type PlatformStatus,
} from '../identity/platform-accounts.js';
import {
  createFaceitState,
  faceitLinkOf,
  unlinkFaceit,
  type FaceitClient,
} from '../identity/faceit.js';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { LOCALE_COOKIE, safeNext } from '../lib/request-context.js';
import { registerViewer } from '../admin/viewer.js';
import { rolesOf } from '../billing/rbac.js';
import { isCountry } from '../i18n/countries.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { createMfaChallenge, MFA_CODE_TTL_MINUTES, verifyMfaChallenge } from '../identity/mfa.js';
import type { Locale, UserRecord } from '../identity/users.js';
import { findUserById, GAME_NICK, LOCALES, maskEmail } from '../identity/users.js';
import type { MessageKey } from '../i18n/messages.js';
import { pageLocale } from '../i18n/page-locale.js';
import { t } from '../i18n/messages.js';
import {
  accountPage,
  alertBox,
  countryField,
  countryLabel,
  escapeHtml,
  hudCard,
  hudHead,
  nameFields,
  primaryButton,
  statTiles,
} from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import { hexAvatar } from '../ui/art.js';
import { clearReturnCookie, returnTargetFor } from '../interaction/return-to.js';
import {
  AVATAR_MAX_BYTES,
  avatarByPublicId,
  avatarEtag,
  processAvatar,
  removeAvatar,
  saveAvatar,
} from '../identity/avatar.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { allowPhoto, announcePhoto, photoPlatform } from './photo-platforms.js';
import type { MailConfig } from '../mail/outbox.js';
import { enqueueEmail } from '../mail/outbox.js';
import { formatDate } from '../mail/templates.js';

export const ACCOUNT_CLIENT_ID = 'gamepro-account';
const STATE_COOKIE = 'gp_acct_state';
/** Para onde ir depois do login do painel: só o valor 'app' (App GamePro). */
const NEXT_COOKIE = 'gp_next';

/** O painel da conta é um app OIDC first-party como qualquer outro: client público com PKCE. */
export async function ensureAccountClient(db: Db, issuer: string): Promise<void> {
  await db.query(
    `insert into oauth_clients (client_id, application_key, name, client_type, redirect_uris,
                                post_logout_redirect_uris, allowed_scopes)
     values ($1, 'gamepro-account', 'GamePro ID — Minha conta', 'public', $2, $3, '{openid,email,profile}')
     on conflict (client_id) do update
       set redirect_uris = excluded.redirect_uris,
           post_logout_redirect_uris = excluded.post_logout_redirect_uris, updated_at = now()`,
    [ACCOUNT_CLIENT_ID, [`${issuer}/account/callback`], [`${issuer}/account`]],
  );
}

function readCookie(req: FastifyRequest, name: string): string | undefined {
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

export function registerAccountPanel(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  opts: {
    issuer: string;
    mail: MailConfig;
    mfaKey: Buffer;
    production: boolean;
    /** FACEIT ligado ao GamePro ID (só quando configurado). */
    faceit?: FaceitClient;
    /** Avisos às plataformas (inativar, reativar, excluir a conta em cada uma). */
    platformEvent?: (
      userId: string,
      type:
        | 'account.provision'
        | 'account.update'
        | 'account.deactivate'
        | 'account.reactivate'
        | 'account.delete',
      appKey?: string,
    ) => Promise<void>;
  },
): void {
  const issuerOrigin = new URL(opts.issuer).origin;

  /** Usuário da sessão SSO do GamePro ID (mesma sessão dos apps conectados). */
  async function currentUser(req: FastifyRequest, reply: FastifyReply): Promise<UserRecord | null> {
    const ctx = provider.createContext(req.raw, reply.raw);
    const session = await provider.Session.get(ctx);
    if (!session.accountId) return null;
    const user = await findUserById(db, session.accountId);
    if (!user || user.status !== 'active') return null;
    await registerViewer(db, user);
    return user;
  }

  function localeFor(req: FastifyRequest, user?: UserRecord | null): Locale {
    return pageLocale(req, user?.preferred_locale);
  }

  /** Defesa em profundidade contra CSRF além do SameSite=Lax: Origin, quando presente, tem de ser o nosso. */
  function sameOrigin(req: FastifyRequest): boolean {
    return sameOriginRequest(req, issuerOrigin);
  }

  function send(reply: FastifyReply, code: number, body: string) {
    return reply.code(code).type('text/html').header('cache-control', 'no-store').send(body);
  }

  async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<UserRecord | null> {
    const user = await currentUser(req, reply);
    if (!user) {
      const lang = localeFor(req);
      reply.redirect(`/account/login?lang=${encodeURIComponent(lang)}`, 303);
      return null;
    }
    return user;
  }

  // Seletor de idioma (topo de todas as páginas): grava o cookie e, com sessão, o idioma do perfil.
  app.get('/locale/:code', async (req, reply) => {
    const code = LOCALES.find((l) => l === (req.params as { code: string }).code);
    const next = safeNext((req.query as { next?: unknown }).next);
    if (!code) return reply.redirect(next, 303);
    const cookie = [
      `${LOCALE_COOKIE}=${encodeURIComponent(code)}`,
      'Path=/',
      'Max-Age=31536000',
      'SameSite=Lax',
      ...(opts.production ? ['Secure'] : []),
    ].join('; ');
    // Só navegação vinda do próprio site altera o perfil (um link de outro site muda no máximo o cookie).
    if (req.headers['sec-fetch-site'] === 'same-origin') {
      const user = await currentUser(req, reply);
      if (user && user.preferred_locale !== code) {
        await db.query('update user_profiles set preferred_locale = $2 where user_id = $1', [
          user.id,
          code,
        ]);
      }
    }
    return reply
      .header('set-cookie', cookie)
      .header('cache-control', 'no-store')
      .redirect(next, 303);
  });

  app.get('/account/login', async (req, reply) => {
    const state = randomBytes(24).toString('base64url');
    const challenge = createHash('sha256').update(randomBytes(32)).digest('base64url');
    const cookie = [
      `${STATE_COOKIE}=${state}`,
      'Path=/account',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=600',
      ...(opts.production ? ['Secure'] : []),
    ].join('; ');
    const params = new URLSearchParams({
      client_id: ACCOUNT_CLIENT_ID,
      response_type: 'code',
      scope: 'openid',
      redirect_uri: `${opts.issuer}/account/callback`,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ui_locales: localeFor(req),
    });
    const q = req.query as { mode?: unknown; next?: unknown } | undefined;
    if (q?.mode === 'register') params.set('gp_mode', 'register');
    // Login aberto pelo App GamePro (/app): termina na escolha de área.
    const next = `${NEXT_COOKIE}=${q?.next === 'app' ? 'app' : ''}; Path=/account; HttpOnly; SameSite=Lax; Max-Age=${q?.next === 'app' ? 1800 : 0}${opts.production ? '; Secure' : ''}`;
    return reply.header('set-cookie', [cookie, next]).redirect(`/oauth/authorize?${params}`, 303);
  });

  app.get('/account/callback', async (req, reply) => {
    const q = req.query as { state?: unknown; error?: unknown };
    const expected = readCookie(req, STATE_COOKIE) ?? '';
    const got = typeof q.state === 'string' ? q.state : '';
    const ok =
      expected.length > 0 &&
      expected.length === got.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(got));
    reply.header(
      'set-cookie',
      `${STATE_COOKIE}=; Path=/account; Max-Age=0; HttpOnly; SameSite=Lax`,
    );
    const toApp = readCookie(req, NEXT_COOKIE) === 'app';
    if (!ok || q.error) return reply.redirect(`/account/login${toApp ? '?next=app' : ''}`, 303);
    if (toApp) {
      reply.header('set-cookie', [
        `${STATE_COOKIE}=; Path=/account; Max-Age=0; HttpOnly; SameSite=Lax`,
        `${NEXT_COOKIE}=; Path=/account; Max-Age=0; HttpOnly; SameSite=Lax`,
        clearReturnCookie(opts.production),
      ]);
      return reply.redirect('/app', 303);
    }
    // Um login começado numa plataforma (Academy, CS2 INSIGHTS…) que se perdeu e terminou aqui: volta
    // para a plataforma, que entra sozinha com esta sessão.
    const target = await returnTargetFor(db, req);
    if (target) {
      reply.header('set-cookie', [
        `${STATE_COOKIE}=; Path=/account; Max-Age=0; HttpOnly; SameSite=Lax`,
        clearReturnCookie(opts.production),
      ]);
      return reply.redirect(target.url, 303);
    }
    // A sessão SSO já foi criada pelo login; o code não é usado pelo painel e expira em 60 s.
    return reply.redirect('/account', 303);
  });

  function overview(
    user: UserRecord,
    locale: Locale,
    notice?: string,
    photo?: string | null,
  ): string {
    const tr = (k: MessageKey) => escapeHtml(t(locale, k));
    const badge = (ok: boolean, yes: MessageKey, no: MessageKey) =>
      `<span class="badge ${ok ? 'badge-ok' : 'badge-warn'}">${tr(ok ? yes : no)}</span>`;
    const country = user.country
      ? countryLabel(locale, user.country)
      : `<span class="hint">${tr('countryUnset')}</span>`;
    const since = escapeHtml(formatDate(new Date(user.created_at), locale));
    return `${hudHead('GamePro ID // ' + t(locale, 'profileSection'), user.display_name, `${tr('memberSince')}: ${since}`, 'A SITE')}
${notice ?? ''}
${statTiles([
  {
    icon: 'id',
    label: t(locale, 'tileId'),
    value: `<code class="gp-id">${escapeHtml(user.public_id)}</code>`,
    tone: 'ct',
  },
  { icon: 'globe', label: t(locale, 'tileCountry'), value: country },
  {
    icon: 'mail',
    label: t(locale, 'tileEmail'),
    value: badge(user.email_verified, 'verifiedYes', 'verifiedNo'),
    tone: user.email_verified ? 'ok' : 'warn',
  },
  {
    icon: 'shield',
    label: t(locale, 'tileSecurity'),
    value: badge(user.mfa_email_enabled, 'mfaStatusOn', 'mfaStatusOff'),
    tone: user.mfa_email_enabled ? 'ok' : 't',
  },
])}
${hudCard(
  t(locale, 'accountSection'),
  `<dl class="kv">
  <dt>${tr('emailLabel')}</dt><dd>${escapeHtml(user.email)}</dd>
  <dt>${tr('accountId')}</dt><dd><code class="gp-id">${escapeHtml(user.public_id)}</code></dd>
  <dt>${tr('memberSince')}</dt><dd>${since}</dd>
</dl>`,
  { icon: 'id', tag: 'CT SPAWN' },
)}
${hudCard(
  t(locale, 'profileNamesTitle'),
  `<form class="names-form" method="post" action="/account/profile/names?lang=${encodeURIComponent(locale)}" data-profile-names>
    <div class="name-pair">${nameFields(locale, { name: user.display_name, nick: user.game_nick })}</div>
    <button class="btn btn-ghost" type="submit">${tr('profileNamesSave')}</button>
  </form>`,
  { icon: 'users', tag: 'LOADOUT' },
)}
<div class="card-pair">${hudCard(
      t(locale, 'avatarTitle'),
      `<div class="avatar-edit">${hexAvatar(user.display_name, 'lg', photo)}<div class="avatar-actions"><p class="hint">${tr('avatarHint')}</p>
  <label class="btn btn-ghost avatar-pick">${tr('avatarChoose')}<input type="file" accept="image/jpeg,image/png,image/webp" data-avatar-upload="/account/avatar" data-err-invalid="${tr('avatarInvalid')}" data-err-large="${tr('avatarTooLarge')}" data-max="${AVATAR_MAX_BYTES}" hidden></label>
  ${photo ? `<form method="post" action="/account/avatar/delete?lang=${encodeURIComponent(locale)}"><button class="btn btn-ghost" type="submit">${tr('avatarRemove')}</button></form>` : ''}
  <p class="hint" role="status" data-avatar-status></p></div></div>`,
      { icon: 'id', tag: 'SKIN', id: 'foto' },
    )}
${hudCard(
  t(locale, 'countryLabel'),
  `<form class="country-form" method="post" action="/account/profile/country?lang=${encodeURIComponent(locale)}">
    ${countryField(locale, user.country)}
    <button class="btn btn-ghost" type="submit">${tr('countrySave')}</button>
  </form>`,
  { icon: 'globe', tag: 'MID' },
)}</div>`;
  }

  function security(
    user: UserRecord,
    locale: Locale,
    notice?: { kind: 'error' | 'success'; key: MessageKey },
    faceit?: { subject: string; nickname: string | null } | null,
  ): string {
    const tr = (k: MessageKey) => escapeHtml(t(locale, k));
    const action = user.mfa_email_enabled ? 'disable' : 'enable';
    const status = user.mfa_email_enabled
      ? `<span class="badge badge-ok">${tr('mfaStatusOn')}</span>`
      : `<span class="badge badge-warn">${tr('mfaStatusOff')}</span>`;
    return `${hudHead('GamePro ID // ' + t(locale, 'navSecurity'), t(locale, 'securityTitle'), undefined, 'B SITE')}
${notice ? alertBox(notice.kind, t(locale, notice.key)) : ''}
${statTiles([
  {
    icon: 'shield',
    label: t(locale, 'mfaTitle'),
    value: status,
    tone: user.mfa_email_enabled ? 'ok' : 't',
  },
  {
    icon: 'mail',
    label: t(locale, 'tileEmail'),
    value: `<span class="badge ${user.email_verified ? 'badge-ok' : 'badge-warn'}">${tr(user.email_verified ? 'verifiedYes' : 'verifiedNo')}</span>`,
    tone: user.email_verified ? 'ok' : 'warn',
  },
])}
${hudCard(
  t(locale, 'mfaTitle'),
  `<p class="hint">${tr('mfaEnableLead')}</p>
  <form method="post" action="/account/security/mfa/start?lang=${encodeURIComponent(locale)}">
    <input type="hidden" name="action" value="${action}">
    <button class="btn${action === 'disable' ? ' btn-ghost' : ''}" type="submit">${tr(action === 'enable' ? 'mfaEnable' : 'mfaDisable')}</button>
  </form>`,
  { icon: 'shield', tag: 'DEFUSE' },
)}
${
  opts.faceit
    ? hudCard(
        t(locale, 'faceitTitle'),
        `<p class="hint">${tr('faceitLead')}</p>
  ${
    faceit
      ? `<p data-faceit-linked>${escapeHtml(t(locale, 'faceitLinkedAs', { nick: faceit.nickname ?? faceit.subject }))}</p>
  <form method="post" action="/account/faceit/unlink?lang=${encodeURIComponent(locale)}"><button class="btn btn-ghost" type="submit">${tr('faceitUnlink')}</button></form>`
      : `<p class="hint">${tr('faceitNone')}</p>
  <a class="btn" href="/account/faceit/link" data-faceit-link>${tr('faceitLink')}</a>`
  }`,
        { icon: 'link', tag: 'FACEIT' },
      )
    : ''
}
${hudCard(
  t(locale, 'password'),
  `<a class="btn btn-ghost" href="/account/password/forgot?lang=${encodeURIComponent(locale)}">${tr('changePasswordLink')}</a>`,
  { icon: 'key', tag: 'LOCKDOWN' },
)}`;
  }

  function page(
    locale: Locale,
    active: 'overview' | 'security' | 'platforms',
    title: string,
    content: string,
  ) {
    return accountPage({
      locale,
      active,
      title,
      content,
      signOutHref: `/oauth/logout?client_id=${ACCOUNT_CLIENT_ID}`,
    });
  }

  app.get('/account', async (req, reply) => {
    const user = await requireUser(req, reply);
    if (!user) return reply;
    const locale = localeFor(req, user);
    return send(
      reply,
      200,
      page(
        locale,
        'overview',
        t(locale, 'accountTitle'),
        overview(user, locale, undefined, await photoOf(user)),
      ),
    );
  });

  async function photoOf(user: UserRecord): Promise<string | null> {
    const etag = await avatarEtag(db, user.id);
    return etag ? `/avatars/${user.public_id}.webp?v=${etag}` : null;
  }

  // ── Foto global ──────────────────────────────────────────────────────────
  // O navegador envia os bytes da imagem (sem multipart); o Core confere o tipo pelos bytes e regrava.
  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'image/webp'],
    { parseAs: 'buffer', bodyLimit: AVATAR_MAX_BYTES },
    (_req, body, done) => done(null, body),
  );

  // Preflight das plataformas. Sem CORS para mais ninguém: o navegador recusa.
  for (const path of ['/account/avatar', '/account/avatar/delete']) {
    app.options(path, async (req, reply) => {
      const origin = await photoPlatform(req, db);
      if (!origin) return reply.code(403).send();
      return allowPhoto(reply, origin).code(204).send();
    });
  }

  /** Dono da foto: a sessão daqui, pedida por esta página ou por uma plataforma. Sem usuário, a resposta já foi. */
  async function photoOwner(
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<{ user: UserRecord | null; platform: boolean }> {
    if (sameOrigin(req)) return { user: await requireUser(req, reply), platform: false };
    const origin = await photoPlatform(req, db);
    if (!origin) {
      reply.code(403).send({ error: 'forbidden' });
      return { user: null, platform: false };
    }
    allowPhoto(reply, origin);
    const user = await currentUser(req, reply);
    if (!user) {
      reply.code(401).send({ error: 'login_required' });
      return { user: null, platform: true };
    }
    // No mesmo navegador, a plataforma pode estar com uma conta e o GamePro ID com outra.
    if (req.headers['x-gamepro-id'] !== user.public_id) {
      reply.code(409).send({ error: 'account_mismatch' });
      return { user: null, platform: true };
    }
    return { user, platform: true };
  }

  app.post(
    '/account/avatar',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, bodyLimit: AVATAR_MAX_BYTES },
    async (req, reply) => {
      const { user } = await photoOwner(req, reply);
      if (!user) return reply;
      const body = req.body;
      if (!Buffer.isBuffer(body)) return reply.code(415).send({ error: 'invalid' });
      const out = await processAvatar(body);
      if (out === 'invalid' || out === 'too_large') {
        await audit(db, {
          actorUserId: user.id,
          actorType: 'user',
          action: 'account.avatar.update',
          targetType: 'user',
          targetId: user.id,
          outcome: 'failure',
          ip: req.ip,
          metadata: { reason: out },
        });
        return reply.code(out === 'too_large' ? 413 : 415).send({ error: out });
      }
      const etag = await saveAvatar(db, user.id, out);
      void announcePhoto(db, user.public_id).catch(() => undefined);
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: 'account.avatar.update',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        ip: req.ip,
        metadata: { bytes: out.length },
      });
      return reply
        .header('cache-control', 'no-store')
        .send({ ok: true, picture: `${opts.issuer}/avatars/${user.public_id}.webp?v=${etag}` });
    },
  );

  app.post(
    '/account/avatar/delete',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { user, platform } = await photoOwner(req, reply);
      if (!user) return reply;
      if (await removeAvatar(db, user.id)) {
        void announcePhoto(db, user.public_id).catch(() => undefined);
        await audit(db, {
          actorUserId: user.id,
          actorType: 'user',
          action: 'account.avatar.remove',
          targetType: 'user',
          targetId: user.id,
          outcome: 'success',
          ip: req.ip,
        });
      }
      if (platform) return reply.send({ ok: true });
      return reply.redirect('/account', 303);
    },
  );

  // Pública: é a URL da claim `picture` que os produtos exibem. Só contas ativas.
  app.get('/avatars/:file', async (req, reply) => {
    const file = String((req.params as { file?: unknown }).file ?? '');
    const m = /^([A-Za-z0-9]{6})\.webp$/.exec(file);
    if (!m?.[1]) return reply.code(404).send();
    const found = await avatarByPublicId(db, m[1]);
    if (!found) return reply.code(404).send();
    const v = (req.query as { v?: unknown }).v;
    return reply
      .type('image/webp')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'")
      .header('cross-origin-resource-policy', 'cross-origin')
      .header(
        'cache-control',
        v === found.etag ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      )
      .header('etag', `"${found.etag}"`)
      .send(found.content);
  });

  const namesSchema = z.object({
    displayName: z.string().trim().min(1).max(80),
    gameNick: GAME_NICK,
  });
  app.post(
    '/account/profile/names',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = await requireUser(req, reply);
      if (!user) return reply;
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const locale = localeFor(req, user);
      const parsed = namesSchema.safeParse(req.body);
      if (!parsed.success) {
        return send(
          reply,
          422,
          page(
            locale,
            'overview',
            t(locale, 'accountTitle'),
            overview(user, locale, alertBox('error', t(locale, 'invalidForm'))),
          ),
        );
      }
      await db.query(
        'update user_profiles set display_name = $2, game_nick = $3 where user_id = $1',
        [user.id, parsed.data.displayName, parsed.data.gameNick],
      );
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: 'account.profile.names',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        ip: req.ip,
      });
      // Nome e nick seguem para as plataformas onde a pessoa tem conta.
      // Falha aqui não desfaz o que foi salvo: o aviso pode ser reenviado depois.
      await opts.platformEvent?.(user.id, 'account.update').catch(() => undefined);
      const fresh = (await findUserById(db, user.id)) ?? user;
      return send(
        reply,
        200,
        page(
          locale,
          'overview',
          t(locale, 'accountTitle'),
          overview(fresh, locale, alertBox('success', t(locale, 'profileNamesSaved'))),
        ),
      );
    },
  );

  app.post(
    '/account/profile/country',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = await requireUser(req, reply);
      if (!user) return reply;
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const locale = localeFor(req, user);
      const raw = (req.body as { country?: unknown } | undefined)?.country;
      const country = raw === '' ? null : isCountry(raw) ? raw : undefined;
      if (country === undefined) return reply.code(400).send({ error: 'bad_request' });
      await db.query('update user_profiles set country = $2 where user_id = $1', [
        user.id,
        country,
      ]);
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: 'account.profile.country',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        ip: req.ip,
      });
      // O país segue para as plataformas onde a pessoa tem conta.
      // Falha aqui não desfaz o que foi salvo: o aviso pode ser reenviado depois.
      await opts.platformEvent?.(user.id, 'account.update').catch(() => undefined);
      const fresh = (await findUserById(db, user.id)) ?? user;
      return send(
        reply,
        200,
        page(
          locale,
          'overview',
          t(locale, 'accountTitle'),
          overview(fresh, locale, alertBox('success', t(locale, 'countrySaved'))),
        ),
      );
    },
  );

  // ───────────────────────── Minhas plataformas ─────────────────────────
  const PLATFORM_NOTICES: Record<string, { kind: 'error' | 'success'; key: MessageKey }> = {
    deactivated: { kind: 'success', key: 'platformDeactivatedOk' },
    reactivated: { kind: 'success', key: 'platformReactivatedOk' },
    deleting: { kind: 'success', key: 'platformDeletingOk' },
    confirm: { kind: 'error', key: 'platformDeleteConfirm' },
    admin_protected: { kind: 'error', key: 'platformAdminProtected' },
  };
  const statusBadge = (locale: Locale, status: PlatformStatus | null) => {
    const map: Record<string, [string, MessageKey]> = {
      active: ['badge-ok', 'platformActive'],
      provisioning: ['badge-warn', 'platformProvisioning'],
      inactive: ['badge-warn', 'platformInactive'],
      deleting: ['badge-warn', 'platformDeleting'],
      deleted: ['badge-err', 'platformDeleted'],
    };
    const [cls, key] = map[status ?? 'provisioning'] ?? ['badge-warn', 'platformProvisioning'];
    return `<span class="badge ${cls}">${escapeHtml(t(locale, key))}</span>`;
  };

  function platforms(
    locale: Locale,
    rows: PlatformAccount[],
    notice?: { kind: 'error' | 'success'; key: MessageKey },
    adminAccount = false,
  ): string {
    const tr = (k: MessageKey) => escapeHtml(t(locale, k));
    const q = `?lang=${encodeURIComponent(locale)}`;
    const cards = rows
      .map((r) => {
        const st = r.status;
        const danger = `<details class="danger-zone"><summary>${tr('platformDelete')}</summary>
<form method="post" action="/account/platforms/${encodeURIComponent(r.app_key)}/delete${q}">
<p class="hint">${tr('platformDeleteLead')}</p>
<label class="check"><input type="checkbox" name="confirm" value="yes" required> <span>${tr('platformDeleteCheck')}</span></label>
<button class="btn btn-danger" type="submit">${tr('platformDeleteButton')}</button></form></details>`;
        const action = (kind: string, cls: string, key: MessageKey) =>
          `<form method="post" action="/account/platforms/${encodeURIComponent(r.app_key)}/${kind}${q}"><button class="${cls}" type="submit">${tr(key)}</button></form>`;
        const primary = adminAccount
          ? ''
          : st === 'active' || st === 'provisioning'
            ? action('deactivate', 'btn btn-ghost', 'platformDeactivate')
            : st === 'inactive'
              ? action('reactivate', 'btn', 'platformReactivate')
              : st === 'deleted'
                ? action('reactivate', 'btn btn-ghost', 'platformRecreate')
                : '';
        const after = adminAccount
          ? `<p class="hint" data-admin-protected>${tr('platformAdminProtected')}</p>`
          : st === 'active' || st === 'provisioning' || st === 'inactive'
            ? danger
            : '';
        // Atalho para a própria plataforma (nova guia), só com a conta ativa: a raiz do site, que entra pelo SSO.
        let launch = '';
        if (r.launch_uri && (st === 'active' || adminAccount)) {
          try {
            const origin = new URL(r.launch_uri).origin;
            launch = `<a class="btn btn-launch" href="${escapeHtml(origin + '/')}" target="_blank" rel="noopener noreferrer" data-launch="${escapeHtml(r.app_key)}">${tr('platformOpen')} <span aria-hidden="true">↗</span></a>`;
          } catch {
            launch = '';
          }
        }
        // Botões lado a lado (desktop e celular); a exclusão fica abaixo, separada.
        const row =
          launch || primary ? `<div class="platform-actions">${launch}${primary}</div>` : '';
        return hudCard(
          r.name,
          `<p data-platform="${escapeHtml(r.app_key)}" data-status="${escapeHtml(st ?? 'none')}">${statusBadge(locale, st)}</p>
<p class="hint">${tr(st === 'inactive' ? 'platformInactiveLead' : st === 'deleted' ? 'platformDeletedLead' : 'platformActiveLead')}</p>${st === 'active' && r.last_result === 'blocked' ? `<p class="alert alert-error" data-delete-blocked>${tr('platformDeleteBlocked')}</p>` : ''}${r.last_result === 'conflict' ? `<p class="alert alert-error">${tr('platformConflict')}</p>` : ''}
${row}${after}`,
          { icon: 'layers', tag: r.app_key.toUpperCase() },
        );
      })
      .join('\n');
    return `${hudHead('GamePro ID // ' + t(locale, 'navPlatforms'), t(locale, 'platformsTitle'), undefined, 'MAP POOL')}
${notice ? alertBox(notice.kind, t(locale, notice.key)) : ''}
<p class="hint">${tr('platformsLead')}</p>
${cards || `<p class="empty-state">${tr('platformsNone')}</p>`}`;
  }

  app.get('/account/platforms', async (req, reply) => {
    const user = await requireUser(req, reply);
    if (!user) return reply;
    const locale = localeFor(req, user);
    const code = (req.query as { done?: unknown }).done;
    const notice = typeof code === 'string' ? PLATFORM_NOTICES[code] : undefined;
    const rows = await listPlatformAccounts(db, user.id);
    const adminAccount = (await rolesOf(db, user.id)).includes('super_admin');
    return send(
      reply,
      200,
      page(
        locale,
        'platforms',
        t(locale, 'platformsTitle'),
        platforms(locale, rows, notice, adminAccount),
      ),
    );
  });

  const platformAction = z.enum(['deactivate', 'reactivate', 'delete']);
  app.post(
    '/account/platforms/:app/:action',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = await requireUser(req, reply);
      if (!user) return reply;
      if (!sameOrigin(req)) return reply.code(403).send();
      const params = req.params as { app?: string; action?: string };
      const action = platformAction.safeParse(params.action);
      const appKey = String(params.app ?? '');
      const rows = await listPlatformAccounts(db, user.id);
      const current = rows.find((r) => r.app_key === appKey);
      if (!action.success || !current || !opts.platformEvent) return reply.code(404).send();
      const lang = `lang=${encodeURIComponent(localeFor(req, user))}`;
      // Conta admin: acesso eterno e protegido — nunca desativa nem exclui conta de plataforma.
      if (action.data !== 'reactivate' && (await rolesOf(db, user.id)).includes('super_admin')) {
        await audit(db, {
          actorUserId: user.id,
          actorType: 'user',
          action: `account.platform_${action.data}`,
          targetType: 'application',
          targetId: appKey,
          outcome: 'denied',
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          metadata: { reason: 'admin_protected' },
        });
        return reply.redirect(`/account/platforms?done=admin_protected&${lang}`, 303);
      }
      if (
        action.data === 'delete' &&
        (req.body as { confirm?: unknown } | undefined)?.confirm !== 'yes'
      ) {
        return reply.redirect(`/account/platforms?done=confirm&${lang}`, 303);
      }
      const type =
        action.data === 'deactivate'
          ? 'account.deactivate'
          : action.data === 'delete'
            ? 'account.delete'
            : current.status === 'deleted'
              ? 'account.provision'
              : 'account.reactivate';
      await opts.platformEvent(user.id, type, appKey);
      if (action.data !== 'reactivate') {
        // Sai daquela plataforma agora (as outras continuam).
        await productLogout(provider, db, user.id, appKey).catch(() => undefined);
      }
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: `account.platform_${action.data}`,
        targetType: 'application',
        targetId: appKey,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });
      const done =
        action.data === 'deactivate'
          ? 'deactivated'
          : action.data === 'delete'
            ? 'deleting'
            : 'reactivated';
      return reply.redirect(`/account/platforms?done=${done}&${lang}`, 303);
    },
  );

  const FACEIT_NOTICES: Record<string, { kind: 'error' | 'success'; key: MessageKey }> = {
    linked: { kind: 'success', key: 'faceitLinkedOk' },
    already: { kind: 'success', key: 'faceitLinkedOk' },
    taken: { kind: 'error', key: 'faceitTaken' },
    other_linked: { kind: 'error', key: 'faceitOtherLinked' },
    failed: { kind: 'error', key: 'faceitLinkFailed' },
    unlinked: { kind: 'success', key: 'faceitUnlinkedOk' },
  };

  app.get('/account/security', async (req, reply) => {
    const user = await requireUser(req, reply);
    if (!user) return reply;
    const locale = localeFor(req, user);
    const code = (req.query as { faceit?: unknown }).faceit;
    const notice = typeof code === 'string' ? FACEIT_NOTICES[code] : undefined;
    const link = opts.faceit ? await faceitLinkOf(db, user.id) : null;
    return send(
      reply,
      200,
      page(locale, 'security', t(locale, 'securityTitle'), security(user, locale, notice, link)),
    );
  });

  app.get(
    '/account/faceit/link',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!opts.faceit) return reply.code(404).send();
      const user = await requireUser(req, reply);
      if (!user) return reply;
      const { state, codeChallenge } = await createFaceitState(db, {
        purpose: 'link',
        userId: user.id,
      });
      return reply.redirect(opts.faceit.authorizeUrl(state, codeChallenge), 303);
    },
  );

  app.post(
    '/account/faceit/unlink',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!opts.faceit) return reply.code(404).send();
      const user = await requireUser(req, reply);
      if (!user) return reply;
      if (!sameOrigin(req)) return reply.code(403).send();
      const removed = await unlinkFaceit(db, user.id);
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: 'auth.faceit_unlink',
        outcome: removed ? 'success' : 'failure',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });
      return reply.redirect('/account/security?faceit=unlinked', 303);
    },
  );

  const actionSchema = z.enum(['enable', 'disable']);

  app.post(
    '/account/security/mfa/start',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = await requireUser(req, reply);
      if (!user) return reply;
      const locale = localeFor(req, user);
      if (!sameOrigin(req)) return reply.code(403).send();
      const action = actionSchema.safeParse((req.body as { action?: unknown } | undefined)?.action);
      if (!action.success || (action.data === 'enable') === user.mfa_email_enabled) {
        return send(
          reply,
          400,
          page(locale, 'security', t(locale, 'securityTitle'), security(user, locale)),
        );
      }
      if (action.data === 'enable' && !user.email_verified) {
        return send(
          reply,
          422,
          page(
            locale,
            'security',
            t(locale, 'securityTitle'),
            security(user, locale, { kind: 'error', key: 'mfaNeedsVerified' }),
          ),
        );
      }
      const code = await createMfaChallenge(db, opts.mfaKey, user.id, action.data, null);
      if (!code) {
        return send(
          reply,
          429,
          page(
            locale,
            'security',
            t(locale, 'securityTitle'),
            security(user, locale, { kind: 'error', key: 'mfaTooMany' }),
          ),
        );
      }
      await enqueueEmail(db, opts.mail, {
        userId: user.id,
        to: user.email,
        template: 'mfa_code',
        locale: user.preferred_locale,
        vars: { code, purpose: action.data, minutes: MFA_CODE_TTL_MINUTES, issuer: opts.issuer },
      });
      return send(
        reply,
        200,
        page(
          locale,
          'security',
          t(locale, 'mfaConfirmTitle'),
          confirmForm(locale, user, action.data),
        ),
      );
    },
  );

  function confirmForm(
    locale: Locale,
    user: UserRecord,
    action: 'enable' | 'disable',
    notice?: MessageKey,
  ): string {
    const tr = (k: MessageKey, v?: Record<string, string>) => escapeHtml(t(locale, k, v));
    return `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h1>${tr('mfaConfirmTitle')}</h1>
<p>${tr('mfaConfirmLead', { email: maskEmail(user.email) })}</p></div>${notice ? alertBox('error', t(locale, notice)) : ''}
<form method="post" action="/account/security/mfa/confirm?lang=${encodeURIComponent(locale)}" novalidate>
  <input type="hidden" name="action" value="${action}">
  <div class="field"><label for="code">${tr('mfaCode')}</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required class="code-input"></div>
  ${primaryButton(t(locale, 'mfaConfirmSubmit'))}
</form>
<p class="alt"><a href="/account/security?lang=${encodeURIComponent(locale)}">${tr('cancel')}</a></p>`;
  }

  app.post(
    '/account/security/mfa/confirm',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const user = await requireUser(req, reply);
      if (!user) return reply;
      const locale = localeFor(req, user);
      if (!sameOrigin(req)) return reply.code(403).send();
      const body = (req.body ?? {}) as { action?: unknown; code?: unknown };
      const action = actionSchema.safeParse(body.action);
      const code = z.string().max(16).safeParse(body.code);
      if (!action.success) return reply.code(400).send();
      const result = code.success
        ? await verifyMfaChallenge(
            db,
            opts.mfaKey,
            { userId: user.id, purpose: action.data },
            code.data,
          )
        : 'invalid';
      await audit(db, {
        actorUserId: user.id,
        actorType: 'user',
        action: action.data === 'enable' ? 'account.mfa_enable' : 'account.mfa_disable',
        outcome: result === 'ok' ? 'success' : 'failure',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: result === 'ok' ? {} : { reason: result },
      });
      if (result !== 'ok') {
        return send(
          reply,
          401,
          page(
            locale,
            'security',
            t(locale, 'mfaConfirmTitle'),
            confirmForm(
              locale,
              user,
              action.data,
              result === 'locked' ? 'mfaLocked' : 'mfaInvalid',
            ),
          ),
        );
      }
      const enabled = action.data === 'enable';
      await db.query('update users set mfa_email_enabled = $2, updated_at = now() where id = $1', [
        user.id,
        enabled,
      ]);
      await enqueueEmail(db, opts.mail, {
        userId: user.id,
        to: user.email,
        template: enabled ? 'mfa_enabled' : 'mfa_disabled',
        locale: user.preferred_locale,
        vars: {
          name: user.display_name,
          date: formatDate(new Date(), user.preferred_locale),
          issuer: opts.issuer,
        },
      });
      const updated = { ...user, mfa_email_enabled: enabled };
      return send(
        reply,
        200,
        page(
          locale,
          'security',
          t(locale, 'securityTitle'),
          security(updated, locale, {
            kind: 'success',
            key: enabled ? 'mfaEnabledDone' : 'mfaDisabledDone',
          }),
        ),
      );
    },
  );
}
