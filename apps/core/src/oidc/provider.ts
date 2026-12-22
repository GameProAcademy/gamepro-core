import Provider, {
  errors,
  type Configuration,
  type JWKS,
  type KoaContextWithOIDC,
} from 'oidc-provider';
import type { Db } from '../db/db.js';
import { loopbackRedirectsAllowed, type Env } from '../env.js';
import { findUserById } from '../identity/users.js';
import { paidAccessBlocked } from '../billing/access-gate.js';
import { appAccessFor } from '../identity/app-access.js';
import { avatarEtag, avatarUrl } from '../identity/avatar.js';
import type { SecretBox } from '../lib/secret-box.js';
import { createAdapterClass } from './adapter.js';
import { escapeHtml, statePage } from '../interaction/html.js';
import { readReturnCookie, returnTargetOf } from '../interaction/return-to.js';
import { resolveLocale, t } from '../i18n/messages.js';

export const OIDC_ROUTES = {
  authorization: '/oauth/authorize',
  token: '/oauth/token',
  userinfo: '/oauth/userinfo',
  revocation: '/oauth/revoke',
  introspection: '/oauth/introspect',
  jwks: '/oauth/jwks',
  end_session: '/oauth/logout',
} as const;

/** Requisições tratadas pelo oidc-provider (e não pelo Fastify). */
export function isOidcPath(url: string): boolean {
  const path = url.split('?')[0] ?? '';
  return path === '/.well-known/openid-configuration' || path.startsWith('/oauth/');
}

const DAY = 24 * 60 * 60;

export function createProvider(env: Env, db: Db, box: SecretBox): Provider {
  const jwks = JSON.parse(env.OIDC_JWKS) as JWKS;
  const secureCookies = env.NODE_ENV === 'production';

  const configuration: Configuration = {
    adapter: createAdapterClass(db, box, { allowLoopback: loopbackRedirectsAllowed(env) }),
    jwks,
    routes: OIDC_ROUTES,
    // Chamadas de saída (back-channel logout) usam a proteção contra SSRF do oidc-provider, que recusa IPs
    // internos. Só nos testes o receptor fica em loopback, então lá a proteção é desligada.
    ...(env.NODE_ENV === 'test'
      ? {
          fetch: (input: string | URL | Request, init?: RequestInit) => {
            const { dispatcher: _omit, ...rest } = (init ?? {}) as RequestInit & {
              dispatcher?: unknown;
            };
            void _omit;
            return globalThis.fetch(input, rest);
          },
        }
      : {}),
    responseTypes: ['code'],
    pkce: { required: () => true },
    scopes: ['openid', 'offline_access', 'email', 'profile'],
    // As claims dos escopos pedidos (email, profile) também vão no ID token, não só no userinfo:
    // o Supabase Auth (Custom OIDC Provider) lê e-mail e nome do ID token.
    conformIdTokenClaims: false,
    // `gp_mode=register` abre a interação já na tela de cadastro (usado por /register). Só um valor aceito.
    extraParams: {
      gp_mode(_ctx, value) {
        if (value !== undefined && value !== 'register')
          throw new errors.InvalidRequest('gp_mode inválido');
      },
    },
    claims: {
      // `amr` (pwd, otp, email) vai no ID token: os apps podem exigir MFA.
      // `gamepro_id`: identificador público de 6 caracteres (padrão do ecossistema); `sub` segue o UUID.
      openid: ['sub', 'amr', 'gamepro_id'],
      email: ['email', 'email_verified'],
      profile: ['name', 'nickname', 'locale', 'country', 'picture'],
    },
    extraClientMetadata: {
      properties: ['gamepro_first_party', 'gamepro_application'],
      validator(_ctx, key, value) {
        if (key === 'gamepro_first_party' && typeof value !== 'boolean') {
          throw new Error('gamepro_first_party deve ser booleano');
        }
        if (key === 'gamepro_application' && typeof value !== 'string') {
          throw new Error('gamepro_application deve ser texto');
        }
      },
    },
    // Acesso por produto (ADR-0012): sem acesso, o grant existente é ignorado e a interação de
    // consentimento recusa com `access_denied` (interaction/routes.ts). Nenhum code é emitido.
    async loadExistingGrant(ctx) {
      const accountId = ctx.oidc.session?.accountId;
      const client = ctx.oidc.client;
      if (!accountId || !client) return undefined;
      const app = String(client.metadata().gamepro_application ?? '');
      if (!(await appAccessFor(db, accountId, app)).allowed) return undefined;
      // Modo pago sem Passe vigente: sem grant reaproveitado → a interação mostra o motivo e leva a /subscribe.
      if (await paidAccessBlocked(db, accountId, app)) return undefined;
      const grantId =
        ctx.oidc.result?.consent?.grantId ?? ctx.oidc.session?.grantIdFor(client.clientId);
      return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
    },
    cookies: {
      keys: env.COOKIE_KEYS.split(',').map((k) => k.trim()),
      long: { signed: true, httpOnly: true, sameSite: 'lax', secure: secureCookies },
      short: { signed: true, httpOnly: true, sameSite: 'lax', secure: secureCookies },
    },
    ttl: {
      AccessToken: 600,
      AuthorizationCode: 60,
      IdToken: 3600,
      Interaction: 3600,
      Session: 14 * DAY,
      Grant: 30 * DAY,
      RefreshToken: 30 * DAY,
    },
    // Apps GamePro precisam de sessão renovável; o refresh token é rotacionado a cada uso.
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    rotateRefreshToken: true,
    features: {
      devInteractions: { enabled: false },
      // Um client só revoga os próprios tokens.
      revocation: {
        enabled: true,
        allowedPolicy: (_ctx, client, token) => token.clientId === client.clientId,
      },
      // Introspecção só para clients confidenciais (servidores), nunca para apps de navegador.
      introspection: {
        enabled: true,
        allowedPolicy: (_ctx, client) => client.clientAuthMethod !== 'none',
      },
      userinfo: { enabled: true },
      // Logout global: cada produto com backchannel_logout_uri recebe um logout_token (ADR-0012).
      backchannelLogout: { enabled: true },
      rpInitiatedLogout: {
        enabled: true,
        logoutSource(ctx: KoaContextWithOIDC, form: string) {
          const locale = resolveLocale(ctx.get('accept-language'));
          ctx.type = 'html';
          ctx.body = statePage({
            locale,
            kind: 'info',
            heading: t(locale, 'logoutTitle'),
            lead: t(locale, 'logoutLead'),
            actions: `${form}<button class="btn" form="op.logoutForm" name="logout" value="yes" type="submit">${escapeHtml(t(locale, 'logoutConfirm'))}</button>`,
          });
        },
        postLogoutSuccessSource(ctx: KoaContextWithOIDC) {
          const locale = resolveLocale(ctx.get('accept-language'));
          ctx.type = 'html';
          ctx.body = statePage({
            locale,
            kind: 'success',
            heading: t(locale, 'logoutDone'),
            lead: t(locale, 'logoutDoneLead'),
          });
        },
      },
    },
    interactions: {
      url: (_ctx, interaction) =>
        `/interaction/${interaction.uid}${interaction.params.gp_mode === 'register' ? '?mode=register' : ''}`,
    },
    clientBasedCORS(_ctx, origin, client) {
      return client.redirectUris?.some((uri) => new URL(uri).origin === origin) ?? false;
    },
    async findAccount(ctx, sub) {
      const user = await findUserById(db, sub);
      if (!user || user.status !== 'active') return undefined;
      // Produto desligado para a conta: refresh e userinfo param de funcionar na hora (a revogação
      // central não depende de o token expirar). Na autorização, quem decide é loadExistingGrant.
      const route = ctx.oidc?.route;
      const client = ctx.oidc?.client;
      if (client && (route === 'token' || route === 'userinfo')) {
        const app = String(client.metadata().gamepro_application ?? '');
        if (!(await appAccessFor(db, user.id, app)).allowed) return undefined;
        // Fim da carência: refresh e userinfo do produto pago param na hora.
        if (await paidAccessBlocked(db, user.id, app)) return undefined;
      }
      const etag = await avatarEtag(db, user.id);
      return {
        accountId: user.id,
        claims: () => ({
          // Foto global (versionada): muda aqui, muda em todos os produtos.
          picture: etag ? avatarUrl(env.ISSUER, user.public_id, etag) : undefined,
          sub: user.id,
          gamepro_id: user.public_id,
          country: user.country ?? undefined,
          email: user.email,
          email_verified: user.email_verified,
          name: user.display_name,
          // Nick no jogo (OIDC `nickname`): Insights, Academy…
          nickname: user.game_nick ?? undefined,
          locale: user.preferred_locale,
        }),
      };
    },
    // O código técnico (ex.: invalid_request) não aparece na tela.
    async renderError(ctx) {
      const locale = resolveLocale(ctx.get('accept-language'));
      // Sessão de login expirada num login começado por uma plataforma: volta para ela e recomeça.
      const returnTo = await returnTargetOf(db, readReturnCookie(ctx.get('cookie'))).catch(
        () => null,
      );
      ctx.type = 'html';
      ctx.body = statePage({
        locale,
        kind: 'error',
        heading: t(locale, 'errorTitle'),
        lead: t(locale, 'sessionExpired'),
        returnTo,
      });
    },
  };

  const provider = new Provider(env.ISSUER, configuration);
  provider.proxy = true;
  return provider;
}
