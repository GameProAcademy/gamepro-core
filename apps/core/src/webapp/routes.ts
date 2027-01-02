import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { registerViewer } from '../admin/viewer.js';
import { bonusAccess } from '../bonus/access.js';
import { UI as BONUS_UI, pick } from '../bonus/content.js';
import { paidAccessBlocked } from '../billing/access-gate.js';
import type { Db } from '../db/db.js';
import { pageLocale } from '../i18n/page-locale.js';
import { appAccessFor } from '../identity/app-access.js';
import { platformBlocked } from '../identity/platform-accounts.js';
import { findUserById, type UserRecord } from '../identity/users.js';
import { CSS_VERSION } from '../interaction/html.js';
import { currentViewer } from '../lib/request-context.js';
import { APP_JS, appServiceWorker } from './client.js';
import { hubPage, installPage, offlinePage, type Area } from './pages.js';
import { at } from './texts.js';

/**
 * App GamePro (pedido do dono, 25/12/2026): um só PWA para Insights, Academy, Lobby e GamePro ID. Ele mora em
 * id.gamepro.gg porque é aqui que fica o login de todos. `scope_extensions` deixa as outras plataformas dentro da
 * mesma janela no computador (cada uma confirma em /.well-known/web-app-origin-association).
 */
export const PLATFORM_ORIGINS = [
  'https://gamepro.network',
  'https://gamepro.academy',
  'https://lobby.gamepro.gg',
  'https://gamepro.gg',
];

const PLATFORMS = [
  { key: 'insights', app: 'cs2pro', name: 'Insights' },
  { key: 'academy', app: 'academy', name: 'Academy' },
  { key: 'lobby', app: 'lobby', name: 'Lobby' },
] as const;

export function appManifest(issuer: string, production: boolean) {
  const icon = (src: string, sizes: string, purpose = 'any') => ({
    src: `/assets/icon/${src}`,
    sizes,
    type: 'image/png',
    purpose,
  });
  const shortcut = (name: string, url: string) => ({
    name,
    url,
    icons: [{ src: '/assets/icon/app-192.png', sizes: '192x192', type: 'image/png' }],
  });
  return {
    id: '/app',
    name: production ? 'GamePro' : 'GamePro (teste)',
    short_name: production ? 'GamePro' : 'GP teste',
    description: 'Insights, Academy, Lobby e GamePro ID em um só app.',
    start_url: '/app',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0b0f14',
    theme_color: '#0b0f14',
    categories: ['games', 'sports', 'education', 'social'],
    icons: [
      icon('app-192.png', '192x192'),
      icon('app-512.png', '512x512'),
      icon('app-maskable-512.png', '512x512', 'maskable'),
    ],
    screenshots: [
      {
        src: '/assets/icon/app-shot-wide.jpg',
        sizes: '1280x720',
        type: 'image/jpeg',
        form_factor: 'wide',
        label: 'Escolha a área: Insights, Academy, Lobby ou a sua conta',
      },
      {
        src: '/assets/icon/app-shot-narrow.jpg',
        sizes: '780x1688',
        type: 'image/jpeg',
        form_factor: 'narrow',
        label: 'Escolha a área: Insights, Academy, Lobby ou a sua conta',
      },
    ],
    shortcuts: [
      ...PLATFORMS.map((p) => shortcut(p.name, `/app/go/${p.key}`)),
      shortcut('GamePro ID', '/account'),
    ],
    scope_extensions: PLATFORM_ORIGINS.map((origin) => ({ type: 'origin', origin })),
    related_applications: [
      { platform: 'webapp', url: `${issuer}/app.webmanifest`, id: `${issuer}/app` },
    ],
    prefer_related_applications: false,
  };
}

export function registerWebApp(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  opts: { issuer: string; production: boolean },
): void {
  const manifest = JSON.stringify(appManifest(opts.issuer, opts.production));
  const version = createHash('sha256')
    .update(APP_JS)
    .update(CSS_VERSION)
    .digest('hex')
    .slice(0, 12);
  const worker = appServiceWorker(version, [
    `/assets/id.css?v=${CSS_VERSION}`,
    '/assets/brand/gamepro-logo.png',
  ]);
  const page = (reply: FastifyReply, body: string) =>
    reply.type('text/html').header('cache-control', 'no-store').send(body);

  // Lido também pelos outros sites (instalação com um clique): sem cookie, sem redirecionamento, CORS aberto.
  app.get('/app.webmanifest', async (_req, reply) =>
    reply
      .type('application/manifest+json')
      .header('cache-control', 'public, max-age=3600')
      .header('access-control-allow-origin', '*')
      .header('cross-origin-resource-policy', 'cross-origin')
      .send(manifest),
  );
  app.get('/assets/app.js', async (_req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .header('cache-control', 'public, max-age=3600, stale-while-revalidate=86400')
      .header('access-control-allow-origin', '*')
      .header('cross-origin-resource-policy', 'cross-origin')
      .send(APP_JS),
  );
  app.get('/app/sw.js', async (_req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header('service-worker-allowed', '/app')
      .send(worker),
  );
  // Android: autoriza cada site GamePro a perguntar ao Chrome se este app está instalado.
  app.get('/.well-known/assetlinks.json', async (_req, reply) =>
    reply
      .type('application/json')
      .header('cache-control', 'public, max-age=3600')
      .send(
        PLATFORM_ORIGINS.map((origin) => ({
          relation: ['delegate_permission/common.query_webapk'],
          target: { namespace: 'web', site: `${origin}/gamepro-app.webmanifest` },
        })),
      ),
  );

  async function currentUser(req: FastifyRequest, reply: FastifyReply): Promise<UserRecord | null> {
    const session = await provider.Session.get(provider.createContext(req.raw, reply.raw));
    if (!session.accountId) return null;
    const user = await findUserById(db, session.accountId);
    if (!user || user.status !== 'active') return null;
    await registerViewer(db, user);
    return user;
  }

  const launchUris = async (): Promise<Map<string, string>> => {
    const rows = await db.query<{ app: string; uri: string }>(
      `select application_key as app, min(initiate_login_uri) as uri from oauth_clients
        where status = 'active' and initiate_login_uri is not null group by application_key`,
    );
    return new Map(rows.map((r) => [r.app, r.uri]));
  };

  // Atalhos do ícone (segurar no celular, botão direito no computador): direto para a área, já entrando.
  app.get('/app/go/:area', async (req, reply) => {
    const area = PLATFORMS.find((p) => p.key === (req.params as { area: string }).area);
    const uri = area && (await launchUris()).get(area.app);
    return reply.header('cache-control', 'no-store').redirect(uri ?? '/app', 303);
  });

  app.get('/app/install', async (req, reply) => {
    const from = (req.query as { from?: unknown }).from;
    const back = PLATFORM_ORIGINS.find((o) => o === from);
    return page(reply, installPage({ locale: pageLocale(req), back: back && `${back}/` }));
  });

  app.get('/app/offline', async (req, reply) => page(reply, offlinePage(pageLocale(req))));

  app.get('/app', async (req, reply) => {
    const user = await currentUser(req, reply);
    if (!user) return reply.redirect('/account/login?next=app', 303);
    const locale = pageLocale(req, user.preferred_locale);
    const l = encodeURIComponent(locale);
    const uris = await launchUris();
    const areas: Area[] = [];
    for (const p of PLATFORMS) {
      const uri = uris.get(p.app);
      if (!uri) continue;
      const access = await appAccessFor(db, user.id, p.app);
      if (!access.allowed && !(await platformBlocked(db, user.id, p.app))) continue;
      if (!access.allowed)
        areas.push({ ...p, state: 'inactive', href: `/account/platforms?lang=${l}` });
      else if (await paidAccessBlocked(db, user.id, p.app))
        areas.push({ ...p, state: 'pass', href: `/subscribe?lang=${l}` });
      else areas.push({ ...p, state: 'open', href: uri });
    }
    areas.push({
      key: 'account',
      name: at(locale, 'accountName'),
      state: 'open',
      href: `/account?lang=${l}`,
    });
    // Bônus do anual: todos entram. Sem o anual, a página mostra os cards fechados e o botão para mudar.
    areas.push({
      key: 'bonus',
      name: pick(BONUS_UI.nav, locale),
      state: (await bonusAccess(db, user.id)).unlocked ? 'open' : 'pass',
      href: `/account/bonus?lang=${l}`,
    });
    return page(
      reply,
      hubPage({
        locale,
        name: user.display_name,
        photo: currentViewer()?.photo ?? null,
        areas,
        signOutHref: `/oauth/logout?client_id=gamepro-account`,
      }),
    );
  });
}
