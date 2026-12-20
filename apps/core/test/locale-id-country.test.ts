/**
 * Seletor de idioma (igual ao do CS2 PRO), ícone do site, Identificador GamePro de 6 caracteres, país no
 * perfil e redirecionamento do domínio antigo.
 */
import { request as httpRequest } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storeEvent, stripeEventSchema } from '../src/billing/events.js';
import { processPendingEvents } from '../src/billing/processor.js';
import { findUserByPublicId } from '../src/identity/users.js';
import {
  authorizeUrl,
  Browser,
  location,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, legacyHosts: 'hub.example.test' });
  await seedPublicClient(h);
});
afterAll(async () => {
  await h?.close();
});

async function login(email: string): Promise<Browser> {
  const b = new Browser(h.base);
  await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email });
  return b;
}

function rawGet(path: string, host: string): Promise<{ status: number; location?: string }> {
  const u = new URL(h.base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: u.hostname, port: u.port, path, method: 'GET', headers: { host } },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, location: res.headers.location });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('seletor de idioma (idêntico ao do CS2 PRO)', () => {
  it('no topo de todas as páginas: globo, bandeira, nome, 5 idiomas na ordem do CS2 PRO, atual marcado', async () => {
    const html = await (await fetch(`${h.base}/?lang=fr`)).text();
    expect(html).toContain('class="lang-select"');
    const order = [...html.matchAll(/class="lang-item"[^>]*lang="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['pt-BR', 'en', 'es', 'fr', 'pt-PT']);
    expect(html).toMatch(/aria-selected="true" data-state="checked" lang="fr"/);
    expect(html).toContain('/assets/flags/fr.svg');
    // Gatilho compacto como no cabeçalho do CS2 PRO: o nome fica só para leitores de tela.
    expect(html).toContain('<span class="lang-label">Français</span>');
    expect(html).toContain('aria-label="Langue"');
    expect(html).toContain('href="/locale/es?next=%2F"');
    // Também nas telas de login (OIDC) e da conta.
    const login = await fetch(`${h.base}/account/login?lang=en`, { redirect: 'manual' });
    expect(login.status).toBe(303);
  });

  it('bandeiras e ícone são servidos com tipo certo e sem execução', async () => {
    for (const c of ['br', 'us', 'es', 'fr', 'pt', 'de', 'jp', 'co']) {
      const r = await fetch(`${h.base}/assets/flags/${c}.svg`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toContain('image/svg+xml');
      expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    }
    expect((await fetch(`${h.base}/assets/flags/zz.svg`)).status).toBe(404);
    expect((await fetch(`${h.base}/assets/flags/..%2Fbrand%2Fgamepro-logo.png`)).status).toBe(404);
    const ico = await fetch(`${h.base}/favicon.ico`);
    expect(ico.status).toBe(200);
    expect(ico.headers.get('content-type')).toContain('image/x-icon');
    const html = await (await fetch(`${h.base}/`)).text();
    expect(html).toContain('<link rel="icon" href="/favicon.ico"');
    expect(html).toContain('/assets/icon/apple-touch-icon.png');
  });

  it('escolher grava o cookie e volta à página; o cookie vale sem ?lang e o ?lang ainda manda', async () => {
    const b = new Browser(h.base);
    const r = await b.request('/locale/es?next=%2Faccount%2Fpassword%2Fforgot%3Fx%3D1');
    expect(r.status).toBe(303);
    expect(location(r)).toBe('/account/password/forgot?x=1');
    expect(r.headers.get('set-cookie')).toMatch(
      /gamepro_locale=es; Path=\/; Max-Age=31536000; SameSite=Lax/,
    );
    expect(await (await b.request('/')).text()).toContain('<html lang="es">');
    expect(await (await b.request('/?lang=en')).text()).toContain('<html lang="en">');
    // Destino externo ou idioma inválido: nunca sai do site.
    expect(location(await b.request('/locale/fr?next=%2F%2Fevil.example'))).toBe('/');
    expect(location(await b.request('/locale/fr?next=https%3A%2F%2Fevil.example'))).toBe('/');
    const bad = await new Browser(h.base).request('/locale/de?next=%2F');
    expect(bad.headers.get('set-cookie')).toBeNull();
  });

  it('com sessão, a escolha feita no próprio site vira o idioma do perfil (link de outro site não)', async () => {
    const id = await seedUser(h, 'idioma@example.com');
    const b = await login('idioma@example.com');
    await b.request('/locale/fr?next=%2Faccount', { headers: { 'sec-fetch-site': 'cross-site' } });
    const locale = async () =>
      (
        await h.db.query<{ preferred_locale: string }>(
          'select preferred_locale from user_profiles where user_id = $1',
          [id],
        )
      )[0]?.preferred_locale;
    expect(await locale()).toBe('pt-BR');
    await b.request('/locale/fr?next=%2Faccount', { headers: { 'sec-fetch-site': 'same-origin' } });
    expect(await locale()).toBe('fr');
    expect(await (await b.request('/account')).text()).toContain('<html lang="fr">');
  });
});

describe('Identificador GamePro (6 caracteres) e país', () => {
  it('toda conta nasce com um ID de 6 caracteres [A-Za-z0-9], único', async () => {
    for (let i = 0; i < 300; i++) await h.db.query('insert into users default values');
    const rows = await h.db.query<{ public_id: string }>('select public_id from users');
    expect(rows.every((r) => /^[A-Za-z0-9]{6}$/.test(r.public_id))).toBe(true);
    expect(new Set(rows.map((r) => r.public_id)).size).toBe(rows.length);
    // Variedade: maiúsculas, minúsculas e dígitos aparecem.
    const all = rows.map((r) => r.public_id).join('');
    expect(all).toMatch(/[A-Z]/);
    expect(all).toMatch(/[a-z]/);
    expect(all).toMatch(/[0-9]/);
    await expect(
      h.db.query(`update users set public_id = 'abc' where public_id = $1`, [
        rows[0]?.public_id ?? '',
      ]),
    ).rejects.toThrow();
  });

  it('cadastro mostra o país (pré-selecionado pela Cloudflare) e grava a escolha; o painel mostra ID e país', async () => {
    const b = new Browser(h.base);
    let res = await b.request(
      authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
    );
    const loc = location(res);
    const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
    res = await b.request(`${loc}${loc.includes('?') ? '&' : '?'}mode=register`, {
      headers: { 'cf-ipcountry': 'PT' },
    });
    const form = await res.text();
    expect(form).toContain('name="country"');
    expect(form).toContain('<option value="PT" selected>');
    const reg = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Ana',
      gameNick: 'Nick01',
      email: 'pais@example.com',
      password: 'correct horse battery',
      locale: 'pt-PT',
      country: 'PT',
    });
    expect(reg.status).toBe(303);
    const [p] = await h.db.query<{ country: string; public_id: string }>(
      `select p.country, u.public_id from user_profiles p join users u on u.id = p.user_id
        join user_emails e on e.user_id = u.id where e.email_normalized = 'pais@example.com'`,
    );
    expect(p?.country).toBe('PT');
    expect((await findUserByPublicId(h.db, p?.public_id ?? ''))?.email).toBe('pais@example.com');

    const panel = await login('pais@example.com');
    const html = await (await panel.request('/account?lang=pt-BR')).text();
    expect(html).toContain(`<code class="gp-id">${p?.public_id}</code>`);
    expect(html).toContain('Portugal');
    // Trocar o país no perfil.
    const upd = await panel.post('/account/profile/country?lang=pt-BR', { country: 'BR' });
    expect(upd.status).toBe(200);
    expect(await upd.text()).toContain('País atualizado.');
    expect((await panel.post('/account/profile/country', { country: 'XX' })).status).toBe(400);
  });

  it('país do perfil vem da cobrança da Stripe só se estiver vazio (nunca sobrescreve)', async () => {
    const empty = await seedUser(h, 'stripe-pais@example.com');
    const chosen = await seedUser(h, 'stripe-tem@example.com');
    await h.db.query(`update user_profiles set country = 'FR' where user_id = $1`, [chosen]);
    let n = 0;
    const checkout = async (user: string, customer: string) => {
      n += 1;
      await storeEvent(
        h.db,
        stripeEventSchema.parse({
          id: `evt_country${n}`,
          object: 'event',
          type: 'checkout.session.completed',
          livemode: false,
          created: Math.floor(Date.now() / 1000) - 5,
          data: {
            object: {
              id: `cs_test_country${n}`,
              object: 'checkout.session',
              mode: 'subscription',
              customer,
              client_reference_id: user,
              customer_details: { email: 'x@example.com', address: { country: 'MX' } },
            },
          },
        }),
      );
    };
    await checkout(empty, 'cus_country1');
    await checkout(chosen, 'cus_country2');
    await processPendingEvents(h.db, { graceDays: 7 });
    const rows = await h.db.query<{ user_id: string; country: string }>(
      'select user_id, country from user_profiles where user_id = any($1::uuid[])',
      [[empty, chosen]],
    );
    const by = Object.fromEntries(rows.map((r) => [r.user_id, r.country]));
    expect(by[empty]).toBe('MX');
    expect(by[chosen]).toBe('FR');
  });
});

describe('domínio antigo → id', () => {
  it('host antigo redireciona com 308 para o issuer; webhook e imagens de e-mail continuam no host antigo', async () => {
    const r = await rawGet('/account?lang=fr', 'hub.example.test');
    expect(r.status).toBe(308);
    expect(r.location).toBe(`${h.base}/account?lang=fr`);
    const hook = await rawGet('/v1/stripe/webhook', 'hub.example.test');
    expect(hook.status).not.toBe(308);
    const img = await rawGet('/assets/email/gamepro-hub-id-logo-v1.png', 'hub.example.test');
    expect(img.status).toBe(200);
    expect((await rawGet('/', new URL(h.base).host)).status).toBe(200);
  });
});

describe('cadastro: idioma do topo, país pela geolocalização, senha dupla com medidor', () => {
  async function registerPage(headers: Record<string, string>, lang = 'es') {
    const b = new Browser(h.base);
    const res = await b.request(
      authorizeUrl({
        client_id: 'cs2pro-web',
        code_challenge: pkcePair().challenge,
        ui_locales: lang,
      }),
    );
    const loc = location(res);
    const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
    const page = await b.request(`${loc}${loc.includes('?') ? '&' : '?'}mode=register`, {
      headers,
    });
    return { b, uid, html: await page.text() };
  }

  it('sem seletor de idioma no formulário (vale o do topo); país pré-selecionado pelo IP; campos de senha lado a lado', async () => {
    const { html } = await registerPage({ 'x-forwarded-for': '177.70.0.1' });
    expect(html).not.toContain('<select id="locale"');
    expect(html).toContain('<input type="hidden" name="locale" value="es">');
    expect(html).toContain('<option value="BR" selected>');
    expect(html).toContain('data-flag-select');
    expect(html).toContain('class="pw-grid"');
    expect(html).toContain('name="passwordConfirm"');
    expect(html).toContain('data-password-meter');
    expect(html).toContain('Mínimo 8 caracteres');
    const pt = await registerPage({ 'x-forwarded-for': '2.80.0.1' });
    expect(pt.html).toContain('<option value="PT" selected>');
  });

  it('senhas diferentes: 422 com aviso; senha de 8 caracteres iguais: conta criada no idioma do topo', async () => {
    const { b, uid } = await registerPage({});
    const bad = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Lu',
      gameNick: 'Nick01',
      email: 'senha8@example.com',
      password: 'abcdefgh',
      passwordConfirm: 'abcdefgX',
      locale: 'es',
      country: 'ES',
    });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toContain('Las contraseñas no coinciden.');
    const ok = await b.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Lu',
      gameNick: 'Nick01',
      email: 'senha8@example.com',
      password: 'abcdefgh',
      passwordConfirm: 'abcdefgh',
      locale: 'es',
      country: 'ES',
    });
    expect(ok.status).toBe(303);
    const [p] = await h.db.query<{ preferred_locale: string; country: string }>(
      `select p.preferred_locale, p.country from user_profiles p join user_emails e on e.user_id = p.user_id
        where e.email_normalized = 'senha8@example.com'`,
    );
    expect(p).toMatchObject({ preferred_locale: 'es', country: 'ES' });
  });

  it('script do site: externo, do próprio domínio, liberado só por script-src self', async () => {
    const js = await fetch(`${h.base}/assets/id.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('text/javascript');
    const body = await js.text();
    expect(body).toContain('data-flag-select');
    expect(body).toContain('data-password-meter');
    const page = await fetch(`${h.base}/`);
    const csp = page.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-inline');
  });

  it('painel mostra a bandeira ao lado do país', async () => {
    const b = await login('pais@example.com');
    const html = await (await b.request('/account?lang=pt-BR')).text();
    expect(html).toMatch(
      /<span class="country-name"><img class="flag" src="\/assets\/flags\/br\.svg"/,
    );
  });
});

describe('cache dos arquivos do site', () => {
  it('CSS e JS com versão (hash) na URL: cache longo só na URL versionada', async () => {
    const html = await (await fetch(`${h.base}/`)).text();
    const css = /href="(\/assets\/id\.css\?v=[0-9a-f]{12})"/.exec(html)?.[1];
    const js = /src="(\/assets\/id\.js\?v=[0-9a-f]{12})"/.exec(html)?.[1];
    expect(css).toBeDefined();
    expect(js).toBeDefined();
    expect((await fetch(`${h.base}${css}`)).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${h.base}${js}`)).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${h.base}/assets/id.css`)).headers.get('cache-control')).toBe('no-cache');
  });
});
