import { countsAsActivity, type ActivityGate } from './lib/activity.js';
import { fileURLToPath } from 'node:url';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import formbody from '@fastify/formbody';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type Provider from 'oidc-provider';
import type { Db } from './db/db.js';
import type { GaClient } from './billing/ga4.js';
import {
  gaFromEnv,
  legacyHosts,
  mailConfigFromEnv,
  stripeWebhookSecrets,
  type Env,
} from './env.js';
import { localeForCountry, visitorCountry } from './i18n/geo-locale.js';
import { readLocaleCookie, runWithRequest } from './lib/request-context.js';
import { registerBillingRoutes } from './billing/routes.js';
import { registerSubscriptionAccountRoutes } from './billing/account-routes.js';
import { BONUS_JS } from './bonus/tools/client.js';
import { BONUS_CSS } from './bonus/tools/styles.js';
import { registerBonusRoutes } from './bonus/routes.js';
import { createPublicPlans } from './billing/public-plans.js';
import { registerAdminRoutes } from './billing/admin-routes.js';
import { registerCheckoutDone } from './billing/checkout-done.js';
import { registerMembersAdmin } from './admin/members.js';
import type { BillingRuntime } from './billing/checkout.js';
import type { BillingContext } from './billing/notify.js';
import { createStripeApi, type StripeApi } from './billing/stripe-api.js';
import { ID_CSS } from './interaction/html.js';
import { ID_JS } from './ui/script.js';
import { loadFont } from './ui/fonts.js';
import { loadImage } from './ui/images.js';
import { registerAccountRoutes } from './account/routes.js';
import { ensureAccountClient, registerAccountPanel } from './account/panel.js';
import { deriveMfaKey } from './identity/mfa.js';
import type { MailConfig } from './mail/outbox.js';
import { registerInteractionRoutes } from './interaction/routes.js';
import { supabaseVerifier, type LegacyVerifier } from './identity/legacy-auth.js';
import { registerSiteRoutes } from './site/routes.js';
import { registerWebApp } from './webapp/routes.js';
import { SecretBox } from './lib/secret-box.js';
import { migrationFiles, pendingMigrations } from './db/migrate.js';
import { createProvider, isOidcPath } from './oidc/provider.js';
import { audit } from './lib/audit.js';
import { faceitHttpClient, type FaceitClient } from './identity/faceit.js';
import {
  deliverDueEvents,
  enqueueAccountEvent,
  type EventType,
  jwksSigner,
  recheckDeleting,
} from './identity/platform-accounts.js';

export interface CoreApp {
  app: FastifyInstance;
  provider: Provider;
  /** Entrega os avisos vencidos às plataformas (o servidor chama a cada 30 s). */
  deliverPlatformEvents: () => Promise<number>;
  /** Relê as origens dos clients para o CSP form-action (o servidor faz sozinho a cada minuto). */
  refreshClientOrigins: () => Promise<void>;
  /** Guarda o que as páginas públicas mostram, antes de o banco dormir. */
  beforeRest: () => Promise<void>;
}

const ROBOTS_DISALLOW = [
  '/oauth/',
  '/interaction/',
  '/account',
  '/auth/',
  '/login',
  '/register',
  '/welcome',
  '/unsubscribe',
  '/checkout/',
  '/locale/',
  '/app/go/',
  '/v1/',
];

const BASE_SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

export interface BuildOptions {
  /** Tentativas de login por IP por minuto. Produção usa o padrão; só testes alteram. */
  loginRateLimit?: number;
  /** Diretório das migrations esperadas (padrão: db/migrations do repositório). */
  migrationsDir?: string;
  /** Pedidos de recuperação de senha por IP por minuto. */
  forgotRateLimit?: number;
  /** Pedidos de link de acesso por IP por minuto. */
  linkRateLimit?: number;
  /** Cliente Stripe (testes injetam um dublê; produção cria a partir de STRIPE_SECRET_KEY). */
  stripe?: StripeApi;
  /** Google Analytics pelo servidor (testes injetam um dublê). */
  ga?: GaClient;
  /** Verificador de senha herdada (testes injetam um dublê; produção usa LEGACY_ACADEMY_*). */
  legacyVerifier?: LegacyVerifier;
  /** Testes: fetch dos avisos às plataformas. */
  eventsFetch?: typeof fetch;
  /** Testes: cliente FACEIT falso (sem rede). */
  faceitClient?: FaceitClient;
  /** Marca pedidos e diz se as tarefas de fundo podem consultar o banco (sem ele, sempre podem). */
  activity?: ActivityGate;
}

const versioned = (req: { query: unknown }) =>
  typeof (req.query as { v?: unknown } | undefined)?.v === 'string';

export async function buildApp(env: Env, db: Db, opts: BuildOptions = {}): Promise<CoreApp> {
  const provider = createProvider(env, db, new SecretBox(env.CLIENT_SECRET_ENCRYPTION_KEY));
  const eventSigner = await jwksSigner(env.ISSUER, env.OIDC_JWKS);
  const deliverPlatformEvents = (userId?: string) =>
    deliverDueEvents(db, eventSigner, {
      ...(opts.eventsFetch ? { fetchImpl: opts.eventsFetch } : {}),
      ...(userId ? { userId } : {}),
    });
  /** Pede a mudança e tenta entregar na hora; o que falhar fica na fila para o servidor reenviar. */
  const platformEvent = async (userId: string, type: EventType, appKey?: string) => {
    if (await enqueueAccountEvent(db, userId, type, appKey)) {
      await deliverPlatformEvents(userId).catch(() => 0);
    }
  };
  // Saída iniciada por um produto (/oauth/logout): cada aviso de back-channel fica na auditoria.
  const auditBackchannel = (
    outcome: 'success' | 'failure',
    client: { clientId: string },
    accountId: string,
    error?: unknown,
  ) =>
    audit(db, {
      actorUserId: null,
      actorType: 'system',
      action: 'auth.backchannel_logout',
      targetType: 'user',
      targetId: accountId,
      outcome,
      metadata: {
        source: 'rp_logout',
        client_id: client.clientId,
        ...(error ? { error: error instanceof Error ? error.message.slice(0, 200) : 'error' } : {}),
      },
    }).catch(() => undefined);
  provider.on('backchannel.success', (_ctx, client, accountId) => {
    void auditBackchannel('success', client, accountId);
  });
  provider.on('backchannel.error', (_ctx, error, client, accountId) => {
    void auditBackchannel('failure', client, accountId, error);
  });
  const oidcCallback = provider.callback();
  const production = env.NODE_ENV === 'production';
  const issuerOrigin = new URL(env.ISSUER).origin;
  const oldHosts = legacyHosts(env);

  // Um único servidor HTTP: rotas OIDC vão direto ao oidc-provider (Koa) sem passar pelo
  // parser de corpo do Fastify; todo o resto é Fastify. Ver ADR-0002.
  const app = Fastify({
    logger:
      env.NODE_ENV === 'test'
        ? false
        : { redact: ['req.headers.authorization', 'req.headers.cookie'] },
    trustProxy: true,
    serverFactory: (handler) =>
      createServer((req: IncomingMessage, res: ServerResponse) => {
        const host = (req.headers.host ?? '').split(':')[0]?.toLowerCase() ?? '';
        const path = req.url ?? '/';
        if (countsAsActivity(req)) opts.activity?.touch();
        if (
          oldHosts.includes(host) &&
          !path.startsWith('/v1/stripe/webhook') &&
          !path.startsWith('/assets/email/')
        ) {
          // Domínio antigo → GamePro ID novo, preservando caminho, query e método (308).
          res.writeHead(308, { location: `${issuerOrigin}${path}`, 'cache-control': 'no-store' });
          res.end();
          return;
        }
        // Idioma: `?lang=` > escolha do seletor (cookie) > país do visitante > navegador > inglês.
        // A escolha e o país entram como preferência do navegador, que todas as rotas já leem.
        const chosen = readLocaleCookie(req.headers.cookie);
        if (chosen) req.headers['accept-language'] = chosen;
        else if (
          !path.startsWith('/assets/') &&
          !path.startsWith('/v1/') &&
          !path.startsWith('/health')
        ) {
          const geo = localeForCountry(visitorCountry(req));
          if (geo) {
            const browser = req.headers['accept-language'];
            req.headers['accept-language'] = browser ? `${geo}, ${browser}` : geo;
          }
        }
        runWithRequest(req, () => {
          if (isOidcPath(path)) {
            for (const [k, v] of Object.entries(BASE_SECURITY_HEADERS)) res.setHeader(k, v);
            if (production) {
              res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
            }
            void oidcCallback(req, res);
            return;
          }
          handler(req, res);
        });
      }),
  });

  // CSP form-action: o Chrome aplica form-action também aos redirecionamentos depois do envio de um
  // formulário. O login termina num redirecionamento para a plataforma (Supabase da Academy, do
  // CS2 INSIGHTS…); com só 'self', o Chrome parava em silêncio na tela de login (achado em
  // 20/12/2026). Lista: origens HTTPS registradas nos clients ativos (redirect, logout e início de
  // login), relida a cada minuto.
  let clientOrigins: string[] = [];
  const loadClientOrigins = async (): Promise<void> => {
    const rows = await db.query<{ uri: string }>(
      `select distinct u as uri from oauth_clients c,
              unnest(c.redirect_uris || c.post_logout_redirect_uris
                     || coalesce(array[c.initiate_login_uri], '{}')) as u
        where c.status = 'active' and u is not null`,
    );
    const origins = new Set<string>();
    for (const r of rows) {
      try {
        const u = new URL(r.uri);
        if (u.protocol === 'https:' || !production) origins.add(u.origin);
      } catch {
        /* URI inválida no cadastro: ignorada */
      }
    }
    origins.delete(new URL(env.ISSUER).origin);
    clientOrigins = [...origins].sort();
  };
  await loadClientOrigins().catch(() => undefined);
  const originsTimer = setInterval(() => {
    if (opts.activity && !opts.activity.awake()) return;
    void loadClientOrigins().catch(() => undefined);
  }, 60_000);
  originsTimer.unref();
  app.addHook('onClose', async () => clearInterval(originsTimer));

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        styleSrc: ["'self'"],
        // Só /assets/id.js (do próprio domínio, sem inline): seletores e medidor de senha.
        scriptSrc: ["'self'"],
        // Só o próprio domínio: o botão Entrar da página inicial busca o formulário de login sem recarregar.
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        formAction: [
          "'self'",
          ...(production ? [] : ['http:']),
          // Função: o helmet chama a cada resposta, então vale a lista mais recente.
          () => clientOrigins.join(' ') || "'self'",
        ],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    },
    hsts: production,
    referrerPolicy: { policy: 'no-referrer' },
  });
  await app.register(rateLimit, { global: false });
  await app.register(formbody, { bodyLimit: 16_384 });

  app.get('/health', async () => ({ status: 'ok' }));
  // Readiness: banco acessível E com todas as migrations que este build conhece. Um deploy cujo
  // pre-deploy não aplicou o schema nunca recebe tráfego (o healthcheck do Railway usa /ready).
  const expectedMigrations = await migrationFiles(
    opts.migrationsDir ?? fileURLToPath(new URL('../../../db/migrations', import.meta.url)),
  );
  // O Railway pergunta a cada 30 s, o tempo todo, e não só no deploy. Uma consulta por pergunta deixaria o banco
  // acordado para sempre. Parado e com a última resposta boa, vale ela; sem confirmação ainda, ou depois de uma
  // falha, sempre consulta.
  let confirmed = false;
  app.get('/ready', async (_req, reply) => {
    if (confirmed && opts.activity && !opts.activity.awake()) return { status: 'ready' };
    confirmed = false;
    try {
      const pending = await pendingMigrations(db, expectedMigrations);
      if (pending.length) return reply.code(503).send({ status: 'migrations_pending' });
      confirmed = true;
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  app.get('/assets/fonts/:file', async (req, reply) => {
    const font = await loadFont((req.params as { file: string }).file);
    if (!font) return reply.code(404).send();
    return reply
      .type('font/woff2')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .header('access-control-allow-origin', '*')
      .send(font);
  });
  for (const dir of ['brand', 'email', 'icon', 'flags', 'product'] as const) {
    app.get(`/assets/${dir}/:file`, async (req, reply) => {
      const img = await loadImage(`${dir}/${(req.params as { file: string }).file}`);
      if (!img) return reply.code(404).send({ error: 'not_found' });
      reply
        .type(img.type)
        .header('cache-control', 'public, max-age=31536000, immutable')
        .header('x-content-type-options', 'nosniff');
      // SVG servido como documento não pode executar nada.
      if (img.type === 'image/svg+xml')
        reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
      if (img.crossOrigin) reply.header('cross-origin-resource-policy', 'cross-origin');
      return reply.send(img.body);
    });
  }
  app.get('/assets/id.js', async (req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .header('cache-control', versioned(req) ? 'public, max-age=31536000, immutable' : 'no-cache')
      .header('x-content-type-options', 'nosniff')
      .send(ID_JS),
  );
  app.get('/assets/bonus.css', async (req, reply) =>
    reply
      .type('text/css')
      .header('cache-control', versioned(req) ? 'public, max-age=31536000, immutable' : 'no-cache')
      .send(BONUS_CSS),
  );
  app.get('/assets/bonus.js', async (req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .header('cache-control', versioned(req) ? 'public, max-age=31536000, immutable' : 'no-cache')
      .header('x-content-type-options', 'nosniff')
      .send(BONUS_JS),
  );
  // Entrar e gerir a conta não são páginas de busca, e cada visita de robô a elas grava no banco e o deixa ligado
  // por mais de 5 min. A página inicial e os planos continuam abertos.
  app.get('/robots.txt', async (_req, reply) =>
    reply
      .type('text/plain')
      .header('cache-control', 'public, max-age=86400')
      .send(
        ['User-agent: *', ...ROBOTS_DISALLOW.map((p) => `Disallow: ${p}`), 'Allow: /', ''].join(
          '\n',
        ),
      ),
  );
  app.get('/favicon.ico', async (_req, reply) => {
    const img = await loadImage('icon/favicon.ico');
    if (!img) return reply.code(404).send();
    return reply.type(img.type).header('cache-control', 'public, max-age=86400').send(img.body);
  });
  // Endereço versionado (?v=hash) nas páginas: pode ficar em cache por 1 ano.
  app.get('/assets/id.css', async (req, reply) =>
    reply
      .type('text/css')
      .header('cache-control', versioned(req) ? 'public, max-age=31536000, immutable' : 'no-cache')
      .send(ID_CSS),
  );

  const mail: MailConfig = mailConfigFromEnv(env);
  const mfaKey = deriveMfaKey(env.CLIENT_SECRET_ENCRYPTION_KEY);
  const faceit =
    opts.faceitClient ??
    (env.FACEIT_CLIENT_ID && env.FACEIT_CLIENT_SECRET
      ? faceitHttpClient({
          clientId: env.FACEIT_CLIENT_ID,
          clientSecret: env.FACEIT_CLIENT_SECRET,
          redirectUri: new URL('/auth/faceit/callback', env.ISSUER).toString(),
        })
      : undefined);
  registerInteractionRoutes(app, provider, db, {
    ...(faceit ? { faceit } : {}),
    production,
    platformEvent,
    linkKeys: env.COOKIE_KEYS.split(',').map((k) => k.trim()),
    loginRateLimit: opts.loginRateLimit ?? 10,
    issuer: env.ISSUER,
    mail,
    mfaKey,
    linkRateLimit: opts.linkRateLimit ?? 5,
    legacy:
      opts.legacyVerifier ??
      (env.LEGACY_ACADEMY_AUTH_URL && env.LEGACY_ACADEMY_ANON_KEY
        ? supabaseVerifier(env.LEGACY_ACADEMY_AUTH_URL, env.LEGACY_ACADEMY_ANON_KEY)
        : undefined),
  });
  await ensureAccountClient(db, env.ISSUER);
  registerAccountPanel(app, provider, db, {
    issuer: env.ISSUER,
    mail,
    mfaKey,
    production,
    ...(faceit ? { faceit } : {}),
    platformEvent,
  });
  const box = new SecretBox(env.CLIENT_SECRET_ENCRYPTION_KEY);
  const livemode = env.STRIPE_MODE === 'live';
  const rt: BillingRuntime = {
    stripe:
      opts.stripe ?? (env.STRIPE_SECRET_KEY ? createStripeApi(env.STRIPE_SECRET_KEY) : undefined),
    livemode,
    issuer: env.ISSUER,
    portalConfiguration: env.STRIPE_PORTAL_CONFIGURATION,
    ga: opts.ga ?? gaFromEnv(env),
  };
  const billingCtx: BillingContext = {
    issuer: env.ISSUER,
    mail,
    legacyCustomerEmails: env.BILLING_LEGACY_EMAILS === 'true',
  };
  registerBillingRoutes(app, provider, db, {
    webhookSecrets: stripeWebhookSecrets(env),
    livemode,
    box,
  });
  const publicPlans = createPublicPlans(db, rt.livemode, opts.activity);
  // Oferta do momento, lida pelas páginas de vendas do gamepro.gg (chave dos dias grátis do Admin). Pública, sem
  // cookie nem dado de pessoa; com o banco em repouso sai da memória e não o acorda.
  app.get('/offer.json', async (_req, reply) => {
    const p = await publicPlans.get();
    return reply
      .header('cache-control', 'public, max-age=30')
      .header('access-control-allow-origin', '*')
      .header('cross-origin-resource-policy', 'cross-origin')
      .send({ trial_days: p.mode === 'paid' ? p.trialDays : 0 });
  });
  registerSubscriptionAccountRoutes(app, provider, db, rt, publicPlans);
  registerBonusRoutes(app, provider, db, rt);
  registerCheckoutDone(app, db, rt);
  registerMembersAdmin(app, provider, db, {
    issuer: env.ISSUER,
    mail,
    csrfKey: env.COOKIE_KEYS.split(',')[0] ?? env.COOKIE_KEYS,
    box,
  });
  registerAdminRoutes(app, provider, db, {
    rt,
    ctx: billingCtx,
    graceDays: env.BILLING_GRACE_DAYS,
    csrfKey: env.COOKIE_KEYS.split(',')[0] ?? env.COOKIE_KEYS,
    legacyImportEnabled: env.BILLING_LEGACY_IMPORT === 'enabled',
  });
  registerWebApp(app, provider, db, { issuer: env.ISSUER, production });
  registerSiteRoutes(app);
  registerAccountRoutes(app, db, {
    issuer: env.ISSUER,
    mail,
    forgotRateLimit: opts.forgotRateLimit ?? 5,
    provider,
  });
  return {
    app,
    provider,
    refreshClientOrigins: () => loadClientOrigins(),
    beforeRest: async () => void (await publicPlans.refresh()),
    deliverPlatformEvents: async () => {
      await recheckDeleting(db);
      return deliverPlatformEvents();
    },
  };
}
