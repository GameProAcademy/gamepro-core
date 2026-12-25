import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCALES } from '../src/identity/users.js';
import { MESSAGES } from '../src/i18n/messages.js';
import {
  Browser,
  authorizeUrl,
  location,
  loginAndGetCode,
  pkcePair,
  seedUser,
  seedPublicClient,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
});
afterAll(async () => {
  await h?.close();
});

async function loginPage(locale: string, mode = '') {
  const b = new Browser(h.base);
  const loc = location(
    await b.request(
      authorizeUrl({
        client_id: 'cs2pro-web',
        code_challenge: pkcePair().challenge,
        ui_locales: locale,
      }),
    ),
  );
  return b.request(`${loc}${mode}`);
}

describe('design system GamePro/CS2', () => {
  it('login e cadastro usam o layout tático nos 5 idiomas', async () => {
    for (const l of LOCALES) {
      for (const mode of ['', '?mode=register']) {
        const html = await (await loginPage(l, mode)).text();
        expect(html).toContain(`lang="${l}"`);
        expect(html).toContain('class="split"');
        expect(html).toContain('GP-ID // TACTICAL GRID');
        expect(html).toContain(MESSAGES[l].heroTitle.replace(/'/g, '&#39;'));
        expect(html).toContain('class="skip"');
      }
    }
  });

  it('nenhum estilo inline, script ou recurso externo (CSP e sem hotlink)', async () => {
    const html = await (await loginPage('pt-BR')).text();
    expect(html).not.toMatch(/\sstyle=/i);
    // Só os dois scripts do próprio domínio (página e App GamePro); nada inline.
    const scripts = [...html.matchAll(/<script[^>]*>/gi)].map((m) => m[0]);
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toMatch(/^<script src="\/assets\/id\.js\?v=[0-9a-f]{12}" defer>$/);
    expect(scripts[1]).toMatch(
      /^<script src="\/assets\/app\.js\?v=[0-9a-f]{12}" data-skip="[\w/,-]+" defer>$/,
    );
    expect(html).not.toMatch(/<script>|<script[^>]*>[^<]+<\/script>/i);
    // Nenhum recurso externo (imagem, script, CSS, fonte). Links externos só os atalhos do ecossistema no topo.
    expect(html).not.toMatch(/\ssrc="https?:\/\//i);
    expect(html).not.toMatch(/<link[^>]*href="https?:\/\//i);
    const external = [...html.matchAll(/<a [^>]*href="(https?:\/\/[^"]+)"[^>]*>/gi)];
    for (const m of external) {
      expect([
        'https://gamepro.network/',
        'https://gamepro.academy/',
        'https://lobby.gamepro.gg/',
      ]).toContain(m[1]);
      expect(m[0]).toContain('rel="noopener noreferrer"');
    }
  });

  it('CSS publicado traz os tokens VGL e as fontes auto-hospedadas', async () => {
    const res = await fetch(`${h.base}/assets/id.css`);
    const css = await res.text();
    expect(res.headers.get('content-type')).toContain('text/css');
    expect(css).toContain('--primary:oklch(0.9 0.19 131)');
    expect(css).toContain('--side-ct');
    expect(css).toContain("font-family:'Chakra Petch'");
    expect(css).toContain('prefers-reduced-motion');
    expect(css).not.toMatch(/url\(https?:/);
  });

  it('serve só as fontes da lista fechada', async () => {
    const ok = await fetch(`${h.base}/assets/fonts/chakra-petch-700-latin.woff2`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('font/woff2');
    expect((await ok.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    for (const bad of ['nope.woff2', '..%2F..%2Fpackage.json', '%2E%2E%2Fsrc%2Fenv.ts']) {
      expect((await fetch(`${h.base}/assets/fonts/${bad}`)).status).toBe(404);
    }
  });

  it('erro de sessão expirada usa a tela de estado', async () => {
    const res = await new Browser(h.base).request('/interaction/abcdefghijklmnop');
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('state-icon');
    // Sem idioma do navegador nem país conhecido: inglês. Botão para entrar de novo, sem código técnico.
    expect(html).toContain(MESSAGES.en.errorTitle);
    expect(html).toContain(`href="/?lang=en">${MESSAGES.en.signInAgain}`);
    expect(html).not.toContain('invalid_request');
  });

  it('tela de confirmação de logout (com sessão) segue a identidade e o idioma', async () => {
    await seedUser(h, 'logout@example.com');
    const b = new Browser(h.base);
    await loginAndGetCode(h, b, { challenge: pkcePair().challenge, email: 'logout@example.com' });
    const res = await b.request('/oauth/logout?client_id=cs2pro-web', {
      headers: { 'accept-language': 'es-ES' },
    });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('lang="es"');
    expect(html).toContain(MESSAGES.es.logoutTitle);
    expect(html).toContain('op.logoutForm');
    expect(html).not.toMatch(/\sstyle=/i);
  });
});
