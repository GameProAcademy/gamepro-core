/** App GamePro (PWA único, pedido do dono de 25/12/2026): manifesto, script comum, instalação e escolha de área. */
import vm from 'node:vm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import { createClient } from '../src/identity/clients.js';
import { countsAsActivity } from '../src/lib/activity.js';
import { APP_JS, INVITE_EVERY_DAYS, INVITE_WINDOW_DAYS } from '../src/webapp/client.js';
import { PLATFORM_ORIGINS } from '../src/webapp/routes.js';
import { APP_TEXTS } from '../src/webapp/texts.js';
import {
  Browser,
  PASSWORD,
  REDIRECT,
  location,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
let userId: string;
const EMAIL = 'app@example.com';

beforeAll(async () => {
  h = await startHarness({ paymentMode: 'paid' });
  userId = await seedUser(h, EMAIL);
  for (const [clientId, app, uri] of [
    ['cs2pro', 'cs2pro', 'https://gamepro.network/login'],
    ['academy', 'academy', 'https://gamepro.academy/login'],
    ['gamepro-lobby-web', 'lobby', 'https://lobby.gamepro.gg/auth/login'],
  ] as const) {
    await createClient(
      h.db,
      h.box,
      {
        clientId,
        applicationKey: app,
        name: clientId,
        type: 'public',
        redirectUris: [REDIRECT],
        postLogoutRedirectUris: [],
      },
      { allowLoopback: true },
    );
    await h.db.query('update oauth_clients set initiate_login_uri = $2 where client_id = $1', [
      clientId,
      uri,
    ]);
  }
  await h.db.query(
    `update billing_applications set launch_status = 'enabled', default_access = true where app_key in ('cs2pro','academy','lobby')`,
  );
});
afterAll(async () => h?.close());
beforeEach(() => resetPaymentModeCache());

/** Segue os redirecionamentos do próprio ID até a tela de login. */
async function follow(browser: Browser, path: string): Promise<{ url: string; res: Response }> {
  let url = path;
  for (let i = 0; i < 8; i++) {
    const res = await browser.request(url);
    if (res.status < 300 || res.status > 399) return { url, res };
    url = location(res);
  }
  throw new Error('redirecionamentos demais');
}
async function signIn(): Promise<{ browser: Browser; end: string; html: string }> {
  const browser = new Browser(h.base);
  const { url } = await follow(browser, '/app');
  expect(url).toMatch(/\/interaction\//);
  const uid = new URL(url, h.base).pathname.split('/')[2] ?? '';
  const res = await browser.post(`/interaction/${uid}/login`, { email: EMAIL, password: PASSWORD });
  const done = await follow(browser, location(res));
  return { browser, end: done.url, html: await done.res.text() };
}
const area = (html: string, key: string) =>
  new RegExp(`href="([^"]+)" data-gp-area="${key}" data-area-state="(\\w+)"`).exec(html)?.slice(1);

describe('manifesto e arquivos do app', () => {
  it('é um só app para as plataformas, legível pelos outros sites', async () => {
    const res = await fetch(`${h.base}/app.webmanifest`);
    expect(res.headers.get('content-type')).toContain('application/manifest+json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const m = (await res.json()) as {
      id: string;
      start_url: string;
      scope: string;
      display: string;
      icons: { src: string; sizes: string; purpose: string }[];
      screenshots: { src: string }[];
      scope_extensions: { type: string; origin: string }[];
    };
    expect(m).toMatchObject({ id: '/app', start_url: '/app', scope: '/', display: 'standalone' });
    expect(m.scope_extensions).toEqual(
      PLATFORM_ORIGINS.map((origin) => ({ type: 'origin', origin })),
    );
    expect(m.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual([
      '192x192 any',
      '512x512 any',
      '512x512 maskable',
    ]);
    for (const i of [...m.icons, ...m.screenshots]) {
      const img = await fetch(h.base + i.src);
      expect(img.status, i.src).toBe(200);
      expect(img.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    }
  });

  it('assetlinks autoriza só os sites GamePro', async () => {
    const links = (await (await fetch(`${h.base}/.well-known/assetlinks.json`)).json()) as {
      relation: string[];
      target: { site: string };
    }[];
    expect(links.map((l) => new URL(l.target.site).origin)).toEqual(PLATFORM_ORIGINS);
    expect(links.every((l) => l.relation[0] === 'delegate_permission/common.query_webapk')).toBe(
      true,
    );
  });

  it('o service worker só alcança /app e nunca guarda uma página com dados', async () => {
    const sw = await (await fetch(`${h.base}/app/sw.js`)).text();
    expect(() => new vm.Script(sw)).not.toThrow();
    expect(sw).not.toContain('.put(');
    expect(APP_JS).toContain("register('/app/sw.js', { scope: '/app' })");
    expect((await fetch(`${h.base}/app/offline`)).status).toBe(200);
  });

  it('script comum: sintaxe válida, aberto aos outros sites, sem cookie e sem acordar o banco', async () => {
    const res = await fetch(`${h.base}/assets/app.js`);
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    const js = await res.text();
    expect(() => new vm.Script(js)).not.toThrow();
    expect(js).not.toMatch(/document\.cookie|innerHTML|eval\(/);
    for (const url of ['/assets/app.js', '/app.webmanifest', '/app/sw.js', '/app/install?lang=en'])
      expect(countsAsActivity({ url, method: 'GET', headers: { cookie: 'a=b' } }), url).toBe(false);
    expect(countsAsActivity({ url: '/app', method: 'GET', headers: { cookie: 'a=b' } })).toBe(true);
  });

  it('o convite volta a cada 2 dias, por 30 dias', () => {
    expect([INVITE_EVERY_DAYS, INVITE_WINDOW_DAYS]).toEqual([2, 30]);
    expect(APP_JS).toContain('now - first >= 30 * DAY');
    expect(APP_JS).toContain('now - last >= 2 * DAY');
  });

  it('todos os textos existem nos 5 idiomas', () => {
    const keys = Object.keys(APP_TEXTS['pt-BR']).sort();
    for (const [locale, texts] of Object.entries(APP_TEXTS)) {
      expect(Object.keys(texts).sort(), locale).toEqual(keys);
      expect(Object.values(texts).every((v) => v.trim().length > 0)).toBe(true);
    }
  });
});

describe('/app', () => {
  it('sem sessão abre o login; depois de entrar, mostra as áreas', async () => {
    const { end, html } = await signIn();
    expect(new URL(end, h.base).pathname).toBe('/app');
    expect(html).toContain('Player');
    expect(area(html, 'lobby')).toEqual(['https://lobby.gamepro.gg/auth/login', 'open']);
    expect(area(html, 'account')?.[1]).toBe('open');
  });

  it('sem Passe, Insights e Academy levam aos planos; com Passe, abrem direto', async () => {
    const { browser, html } = await signIn();
    expect(area(html, 'insights')).toEqual(['/subscribe?lang=pt-BR', 'pass']);
    expect(area(html, 'academy')?.[1]).toBe('pass');
    // Bônus: o card aparece para todos, por último; sem o anual, leva aos cards fechados e ao botão do anual.
    expect(area(html, 'bonus')).toEqual(['/account/bonus?lang=pt-BR', 'pass']);
    expect(html).toContain('Só no plano anual');
    expect(html.lastIndexOf('data-gp-area="')).toBe(html.indexOf('data-gp-area="bonus"'));
    await h.db.query(
      `update billing_settings set value = '"free"'::jsonb where key = 'payment_mode'`,
    );
    resetPaymentModeCache();
    const free = await (await browser.request('/app')).text();
    expect(area(free, 'insights')).toEqual(['https://gamepro.network/login', 'open']);
    expect(area(free, 'bonus')?.[1]).toBe('open');
    await h.db.query(
      `update billing_settings set value = '"paid"'::jsonb where key = 'payment_mode'`,
    );
  });

  it('plataforma inativada pela pessoa oferece reativar; produto desligado some', async () => {
    const { browser } = await signIn();
    await h.db.query(
      `insert into user_product_accounts (user_id, app_key, status) values ($1, 'lobby', 'inactive')
       on conflict (user_id, app_key) do update set status = 'inactive'`,
      [userId],
    );
    let html = await (await browser.request('/app')).text();
    expect(area(html, 'lobby')).toEqual(['/account/platforms?lang=pt-BR', 'inactive']);
    await h.db.query('delete from user_product_accounts where user_id = $1', [userId]);
    await h.db.query(
      `update billing_applications set launch_status = 'disabled' where app_key = 'lobby'`,
    );
    html = await (await browser.request('/app')).text();
    expect(area(html, 'lobby')).toBeUndefined();
    await h.db.query(
      `update billing_applications set launch_status = 'enabled' where app_key = 'lobby'`,
    );
  });

  it('o login normal do painel continua terminando em /account', async () => {
    const browser = new Browser(h.base);
    const { url } = await follow(browser, '/account/login');
    const uid = new URL(url, h.base).pathname.split('/')[2] ?? '';
    const res = await browser.post(`/interaction/${uid}/login`, {
      email: EMAIL,
      password: PASSWORD,
    });
    expect(new URL((await follow(browser, location(res))).url, h.base).pathname).toBe('/account');
  });

  it('atalhos do ícone: só áreas conhecidas', async () => {
    const go = async (a: string) =>
      location(await fetch(`${h.base}/app/go/${a}`, { redirect: 'manual' }));
    expect(await go('lobby')).toBe('https://lobby.gamepro.gg/auth/login');
    expect(await go('https:evil.example')).toBe('/app');
  });
});

describe('/app/install', () => {
  it('nos 5 idiomas, com voltar só para sites GamePro', async () => {
    for (const lang of Object.keys(APP_TEXTS)) {
      const html = await (await fetch(`${h.base}/app/install?lang=${lang}`)).text();
      expect(html).toContain('data-app-go');
      expect(html).toContain('<link rel="manifest" href="/app.webmanifest">');
    }
    const from = async (v: string) =>
      (await fetch(`${h.base}/app/install?from=${encodeURIComponent(v)}`)).text();
    expect(await from('https://gamepro.academy')).toContain('href="https://gamepro.academy/"');
    expect(await from('https://evil.example')).not.toContain('href="https://evil');
  });

  it('todas as páginas do GamePro ID têm o botão, escondido até o script decidir', async () => {
    const html = await (await fetch(`${h.base}/?lang=pt-BR`)).text();
    expect(html).toMatch(/data-gp-app-install hidden/);
    expect(html).toContain('/assets/app.js?v=');
  });
});
