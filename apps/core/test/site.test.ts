import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCALES } from '../src/identity/users.js';
import { t } from '../src/i18n/messages.js';
import { escapeHtml } from '../src/interaction/html.js';
import { Browser, location, startHarness, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h?.close();
});

const html = { accept: 'text/html,application/xhtml+xml' };

describe('página inicial do GamePro ID', () => {
  it.each(LOCALES)('/ em %s: HTML traduzido, atalhos, sem estilo/script inline', async (locale) => {
    const res = await fetch(`${h.base}/?lang=${locale}`, { headers: html });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    const body = await res.text();
    expect(body).toContain(`<html lang="${locale}">`);
    expect(body).toContain('<title>GamePro ID</title>');
    expect(body).toContain(escapeHtml(t(locale, 'homeTitle')));
    expect(body).toContain(escapeHtml(t(locale, 'heroTitle')));
    expect(body).toContain(`href="/login?lang=${encodeURIComponent(locale)}"`);
    expect(body).toContain(`href="/register?lang=${encodeURIComponent(locale)}"`);
    // Idioma só pelo seletor do topo (a lista antiga no painel saiu); login troca o painel sem recarregar.
    expect(body).not.toContain('lang-switch');
    expect(body).toContain(`href="/login?lang=${encodeURIComponent(locale)}" data-swap-login>`);
    expect(body).toContain(escapeHtml(t(locale, 'homeLead')));
    expect(body).toContain(escapeHtml(t(locale, 'heroLead')));
    for (const name of ['Insights', 'Academy', 'Lobby', t(locale, 'topTeams')])
      expect(body).toContain(`<span class="app-name">${escapeHtml(name)}</span>`);
    for (const key of [
      'homeAppInsights',
      'homeAppTeams',
      'homeAppAcademy',
      'homeAppLobby',
    ] as const)
      expect(body).toContain(escapeHtml(t(locale, key)));
    expect(body).not.toContain('CS2 PRO');
    expect(body).not.toContain('Community');
    expect(body).not.toMatch(/style="/);
    // Só os dois scripts do próprio domínio (página e App GamePro); nada inline.
    const scripts = [...body.matchAll(/<script[^>]*>/gi)].map((m) => m[0]);
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toMatch(/^<script src="\/assets\/id\.js\?v=[0-9a-f]{12}" defer>$/);
    expect(scripts[1]).toMatch(
      /^<script src="\/assets\/app\.js\?v=[0-9a-f]{12}" data-skip="[\w/,-]+" defer>$/,
    );
    expect(body).not.toMatch(/<script>|<script[^>]*>[^<]+<\/script>/i);
    expect(body).not.toContain('Route GET');
  });

  it('textos da página inicial em pt-BR, como pedido pelo dono', async () => {
    const body = await (await fetch(`${h.base}/?lang=pt-BR`, { headers: html })).text();
    expect(body).toContain(
      'Tudo com verificação de e-mail, código de segurança e controle das suas sessões.',
    );
    expect(body).toContain(
      'O GamePro ID conecta Insights, Times, Academy e Lobby com um único login seguro.',
    );
    expect(body).toContain('Gerenciamento de Equipes.');
    expect(body).toContain('Ponto de Encontro da Comunidade.');
  });

  it('idioma: país do visitante antes do navegador; sem os dois, inglês; escolha do seletor vence', async () => {
    const lang = async (headers: Record<string, string>) =>
      /<html lang="([^"]+)">/.exec(
        await (await fetch(`${h.base}/`, { headers: { ...html, ...headers } })).text(),
      )?.[1];
    expect(await lang({ 'x-forwarded-for': '177.70.0.1', 'accept-language': 'fr-FR' })).toBe(
      'pt-BR',
    );
    expect(await lang({ 'x-forwarded-for': '2.80.0.1' })).toBe('pt-PT');
    expect(await lang({ 'accept-language': 'es-AR,es;q=0.9' })).toBe('es');
    expect(await lang({ 'accept-language': 'de-DE,de;q=0.9' })).toBe('en');
    expect(await lang({})).toBe('en');
    expect(await lang({ 'x-forwarded-for': '177.70.0.1', cookie: 'gamepro_locale=fr' })).toBe('fr');
  });

  it('sem ?lang usa o Accept-Language', async () => {
    const res = await fetch(`${h.base}/`, {
      headers: { ...html, 'accept-language': 'fr-FR,fr;q=0.9' },
    });
    expect(await res.text()).toContain('<html lang="fr">');
  });
});

describe('atalhos /login e /register', () => {
  it('/login leva ao login do painel no idioma pedido', async () => {
    const res = await fetch(`${h.base}/login?lang=es`, { redirect: 'manual' });
    expect(res.status).toBe(303);
    expect(location(res)).toBe('/account/login?lang=es');
  });

  it('/register abre a interação direto na tela de cadastro', async () => {
    const b = new Browser(h.base);
    const r1 = await b.request('/register?lang=en');
    expect(location(r1)).toBe('/account/login?mode=register&lang=en');
    const r2 = await b.request(location(r1));
    expect(location(r2)).toContain('gp_mode=register');
    const r3 = await b.request(location(r2));
    const interaction = location(r3);
    expect(interaction).toMatch(/^\/interaction\/[^/?]+\?mode=register$/);
    const page = await (await b.request(interaction)).text();
    expect(page).toContain(escapeHtml(t('en', 'registerTitle')));
  });

  it('gp_mode só aceita "register" (outro valor volta ao client como invalid_request)', async () => {
    const b = new Browser(h.base);
    const r = await b.request('/account/login');
    const url = new URL(location(r), h.base);
    url.searchParams.set('gp_mode', 'admin');
    const bad = await b.request(`${url.pathname}${url.search}`);
    expect(bad.status).toBe(303);
    const back = new URL(location(bad));
    expect(back.pathname).toBe('/account/callback');
    expect(back.searchParams.get('error')).toBe('invalid_request');
  });
});

describe('páginas de erro', () => {
  it('404 em HTML para navegador, JSON enxuto para API, sem mensagem interna', async () => {
    const page = await fetch(`${h.base}/nao-existe?lang=pt-PT`, { headers: html });
    expect(page.status).toBe(404);
    const body = await page.text();
    expect(body).toContain(escapeHtml(t('pt-PT', 'notFoundTitle')));
    expect(body).not.toContain('Route GET');
    const api = await fetch(`${h.base}/nao-existe`, { headers: { accept: 'application/json' } });
    expect(api.status).toBe(404);
    expect(await api.json()).toEqual({ error: 'not_found' });
  });

  it('saída concluída e "Algo saiu do mapa" mostram o botão Entrar novamente, sem código técnico', async () => {
    const out = await (
      await fetch(`${h.base}/oauth/logout/success?lang=pt-BR`, {
        headers: { ...html, 'accept-language': 'pt-BR' },
      })
    ).text();
    expect(out).toContain(escapeHtml(t('pt-BR', 'logoutDone')));
    expect(out).toContain(`href="/?lang=pt-BR">Entrar novamente`);
    const bad = await (
      await fetch(`${h.base}/oauth/logout/confirm`, {
        method: 'POST',
        headers: { ...html, 'accept-language': 'pt-BR' },
      })
    ).text();
    expect(bad).toContain('Algo saiu do mapa');
    expect(bad).toContain(`href="/?lang=pt-BR">Entrar novamente`);
    expect(bad).not.toContain('invalid_request');
    expect(bad).not.toContain('<code>');
  });

  it('parâmetro inválido vira 400 (antes caía em 500), sem detalhes de validação', async () => {
    const res = await fetch(`${h.base}/interaction/${encodeURIComponent('<script>')}`, {
      headers: { accept: 'application/json' },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_request' });
  });

  it('as rotas técnicas continuam respondendo JSON', async () => {
    expect((await fetch(`${h.base}/health`)).status).toBe(200);
    const disc = await fetch(`${h.base}/.well-known/openid-configuration`);
    expect(disc.status).toBe(200);
    expect(((await disc.json()) as { issuer: string }).issuer).toBe(h.base);
    expect((await fetch(`${h.base}/oauth/jwks`)).status).toBe(200);
  });
});

describe('imagens da marca', () => {
  it('logo do e-mail: PNG, cache imutável, carregável de outros domínios (webmail)', async () => {
    const res = await fetch(`${h.base}/assets/email/gamepro-hub-id-logo-v1.png`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
  });

  it('logo do site: same-origin; lista fechada contra nomes e caminhos arbitrários', async () => {
    const site = await fetch(`${h.base}/assets/brand/gamepro-logo.png`);
    expect(site.status).toBe(200);
    expect(site.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    for (const path of [
      '/assets/email/outra.png',
      '/assets/brand/..%2F..%2Fpackage.json',
      '/assets/email/..%2Fbrand%2Fgamepro-logo.png',
    ]) {
      expect((await fetch(`${h.base}${path}`)).status).toBe(404);
    }
  });

  it('cabeçalho do site usa a logo e "HUB ID"', async () => {
    const body = await (await fetch(`${h.base}/?lang=en`, { headers: html })).text();
    expect(body).toContain('src="/assets/brand/gamepro-logo.png"');
    expect(body).toContain('>HUB ID</span>');
  });

  it('robots.txt fecha login e conta para buscadores e deixa início e planos abertos', async () => {
    const r = await fetch(`${h.base}/robots.txt`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/plain');
    const lines = (await r.text()).split('\n');
    for (const p of ['/oauth/', '/interaction/', '/account', '/register', '/login'])
      expect(lines).toContain(`Disallow: ${p}`);
    expect(lines).toContain('Allow: /');
    expect(lines.some((l) => l === 'Disallow: /' || l.includes('/subscribe'))).toBe(false);
  });
});
