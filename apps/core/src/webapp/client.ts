import { APP_ICON_DATA } from './icon-data.js';
import { APP_TEXTS, type AppText } from './texts.js';

/**
 * Script comum do App GamePro (/assets/app.js). Um só arquivo, carregado por todas as plataformas:
 *
 *   <script async src="https://id.gamepro.gg/assets/app.js" data-skip="/upload,/coach"></script>
 *
 * Faz três coisas: o convite para instalar, o botão "Instalar App" dos menus e a página /app/install.
 * - `data-skip`: começos de caminho onde o convite não aparece; `data-after`: seletor que precisa sair da
 *   tela antes do convite (ex.: aviso de cookies).
 * - Menus estáticos: qualquer elemento com `data-gp-app-install` (e `data-gp-app-label` no texto).
 * - Menus em React: `window.GameProApp.state` + evento `gamepro-app`; o clique chama `GameProApp.act()`.
 *
 * Lugar do convite: canto inferior; a plataforma pode subi-lo com `[data-gp-app-invite]{--gp-app-bottom:…}`.
 *
 * Estados: `available` (mostrar "Instalar App"), `installed` (esconder), `inside` (já está dentro do app: o
 * mesmo lugar do menu vira "Trocar de área").
 *
 * "Instalado" só vem de sinal do navegador (janela do app, `appinstalled`, `getInstalledRelatedApps`, instalação
 * aceita por `navigator.install`) ou da própria pessoa em "Já instalei". Nada aqui lê cookie nem conta.
 */
const SHARED: AppText[] = [
  'menu',
  'switchArea',
  'inviteTitle',
  'inviteBody',
  'install',
  'close',
  'already',
];
const texts = JSON.stringify(
  Object.fromEntries(
    Object.entries(APP_TEXTS).map(([l, t]) => [
      l,
      Object.fromEntries(SHARED.map((k) => [k, t[k]])),
    ]),
  ),
);

/** O convite volta a cada 2 dias, por 30 dias contados da primeira vez (pedido do dono, 25/12/2026). */
export const INVITE_EVERY_DAYS = 2;
export const INVITE_WINDOW_DAYS = 30;

const CSS = String.raw`
:host{all:initial}
.box{position:fixed;z-index:2147483000;right:20px;bottom:var(--gp-app-bottom,20px);width:min(400px,calc(100vw - 24px));box-sizing:border-box;padding:18px;border-radius:18px;color:#f2f5f3;font:400 15px/1.5 'IBM Plex Sans',ui-sans-serif,system-ui,sans-serif;background:linear-gradient(160deg,#1a2126,#0e1316);border:1px solid rgba(164,238,101,.35);box-shadow:0 24px 70px -18px rgba(0,0,0,.85),0 0 50px -22px rgba(164,238,101,.7);animation:in .7s cubic-bezier(.16,1,.3,1) both}
.top{display:flex;gap:14px;align-items:center;padding-right:34px}
.ico{flex:none;width:52px;height:52px;border-radius:14px;display:block}
h2{margin:0;font:700 18px/1.2 'Chakra Petch',ui-sans-serif,system-ui,sans-serif}
p{margin:4px 0 0;color:#aab4ae;font-size:14px}
.row{display:flex;gap:10px;align-items:center;margin-top:16px}
button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}
button:focus-visible{outline:2px solid #a4ee65;outline-offset:2px}
.go{flex:1;min-height:46px;border-radius:12px;font:700 15px/1 'Chakra Petch',ui-sans-serif,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#0b1408;background:linear-gradient(60deg,#a4ee65,#23ad27)}
.go:hover{filter:brightness(1.08)}
.later{min-height:46px;padding:0 12px;color:#aab4ae;font-size:14px;text-decoration:underline;text-underline-offset:3px}
.x{position:absolute;top:8px;right:8px;width:40px;height:40px;border-radius:10px;color:#aab4ae;display:grid;place-items:center}
.x:hover,.later:hover{color:#fff}
.x svg{width:18px;height:18px}
@keyframes in{from{opacity:0;transform:translateY(28px)}}
@media (max-width:640px){.box{right:12px;left:12px;bottom:calc(var(--gp-app-bottom,12px) + env(safe-area-inset-bottom));width:auto}}
@media (prefers-reduced-motion:reduce){.box{animation:none}}
`;

export const APP_JS = String.raw`(() => {
  'use strict';
  if (window.GameProApp) return;
  const me = document.currentScript;
  const HOME = new URL(me && me.src ? me.src : location.href).origin;
  const APP = HOME + '/app', PAGE = HOME + '/app/install', MANIFEST = HOME + '/app.webmanifest';
  const own = location.origin === HOME;
  const TEXTS = ${texts};
  const DAY = 864e5;
  const lang = () => {
    const l = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
    return l === 'pt-pt' ? 'pt-PT' : l.startsWith('pt') ? 'pt-BR' : l.startsWith('es') ? 'es' : l.startsWith('fr') ? 'fr' : 'en';
  };
  const t = (k) => TEXTS[lang()][k];
  const store = (s) => ({
    get: (k) => { try { return s().getItem('gp.app.' + k); } catch (e) { return null; } },
    set: (k, v) => { try { s().setItem('gp.app.' + k, v); return true; } catch (e) { return false; } },
    del: (k) => { try { s().removeItem('gp.app.' + k); } catch (e) { /* bloqueado */ } },
  });
  const disk = store(() => localStorage), tab = store(() => sessionStorage);
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inapp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|LinkedInApp|Pinterest|; wv\)|GSA\//.test(ua);
  const chromium = /Chrome\/|Chromium/.test(ua);
  const macSafari = !ios && /Macintosh/.test(ua) && /Version\/[\d.]+.*Safari/.test(ua) && !chromium;
  const mode = () => prompt ? 'prompt' : inapp ? 'inapp' : ios ? 'ios' : android ? 'android'
    : macSafari ? 'mac' : chromium ? 'desk' : 'other';

  // Janela de app. O app antigo do Insights abria com ?source=pwa: ele não conta, e recebe o convite do novo.
  const windowed = () => ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen'].some((m) => matchMedia('(display-mode: ' + m + ')').matches)
    || navigator.standalone === true;
  if (!own && /[?&]source=pwa(&|$)/.test(location.search)) tab.set('old', '1');
  const inside = () => windowed() && (own || !tab.get('old')) && !document.fullscreenElement;

  let prompt = null;
  let state = 'unknown';
  const label = () => state === 'inside' ? t('switchArea') : t('menu');
  const paint = () => {
    for (const el of document.querySelectorAll('[data-gp-app-install]')) {
      const hide = state === 'installed' || state === 'unknown' || (state === 'inside' && el.hasAttribute('data-gp-app-only-install'));
      el.hidden = hide;
      const l = el.querySelector('[data-gp-app-label]') || (el.hasAttribute('data-gp-app-label') ? el : null);
      if (l && l.textContent !== label()) l.textContent = label();
    }
  };
  const set = (next) => {
    if (next === state) return;
    state = next;
    api.state = next;
    if (next === 'inside' || next === 'installed') close();
    paint();
    window.dispatchEvent(new CustomEvent('gamepro-app', { detail: { state: next } }));
  };
  const installed = () => { disk.set('installed', String(Date.now())); prompt = null; if (state !== 'inside') set('installed'); };

  const page = () => {
    const u = new URL(PAGE);
    u.searchParams.set('lang', lang());
    if (!own) u.searchParams.set('from', location.origin);
    location.assign(u.href);
  };
  // Um clique, o caminho mais curto que o navegador permite. Devolve true quando algo nativo respondeu.
  const native = async () => {
    if (prompt) {
      const p = prompt;
      prompt = null;
      try {
        await p.prompt();
        const c = await p.userChoice;
        if (c && c.outcome === 'accepted') close();
        return true;
      } catch (e) { return false; }
    }
    if (typeof navigator.install === 'function' && !android && !ios) {
      const at = Date.now();
      try {
        await (own ? navigator.install() : navigator.install({ manifest: MANIFEST, manifestId: APP }));
        installed();
        return true;
      } catch (e) {
        // Recusa de quem viu a janela: respeita. Falha imediata: ninguém viu nada, segue para a página.
        return Boolean(e && e.name === 'AbortError' && Date.now() - at > 600);
      }
    }
    return false;
  };
  let busy = false; // a janela de instalação do navegador está aberta: o convite espera
  const act = async () => {
    if (state === 'inside') { location.assign(APP); return; }
    if (busy) return;
    busy = true;
    try { if (await native()) { close(); return; } } finally { busy = false; }
    if (installer) steps(); else page();
  };

  // Convite
  let host = null;
  function close() { if (host) { host.remove(); host = null; } }
  const show = () => {
    if (host || state !== 'available' || !document.body) return;
    const now = Date.now();
    if (!disk.get('first')) disk.set('first', String(now));
    if (!disk.set('last', String(now))) return;
    host = document.createElement('div');
    host.setAttribute('data-gp-app-invite', '');
    const root = host.attachShadow({ mode: 'open' });
    const css = ${JSON.stringify(CSS)};
    try { const s = new CSSStyleSheet(); s.replaceSync(css); root.adoptedStyleSheets = [s]; }
    catch (e) { const s = document.createElement('style'); s.textContent = css; root.append(s); }
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const box = el('section', 'box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'gp-app-title');
    box.lang = lang();
    const top = el('div', 'top');
    const img = el('img', 'ico');
    img.src = '${APP_ICON_DATA}';
    img.alt = '';
    top.append(img);
    const copy = el('div');
    const h = el('h2', '', t('inviteTitle'));
    h.id = 'gp-app-title';
    copy.append(h, el('p', '', t('inviteBody')));
    top.append(copy);
    const row = el('div', 'row');
    const go = el('button', 'go', t('install'));
    go.type = 'button';
    go.addEventListener('click', () => void act());
    const done = el('button', 'later', t('already'));
    done.type = 'button';
    done.addEventListener('click', installed);
    row.append(go, done);
    const x = el('button', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', t('close'));
    const cross = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>', 'image/svg+xml');
    x.append(document.importNode(cross.documentElement, true));
    x.addEventListener('click', close);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    box.append(top, row, x);
    root.append(box);
    document.body.append(host);
  };
  const due = (now) => {
    const n = (k) => { const v = Number(disk.get(k)); return v > 0 && v <= now ? v : 0; };
    const first = n('first'), last = n('last');
    if (first && now - first >= ${INVITE_WINDOW_DAYS} * DAY) return false;
    return !last || now - last >= ${INVITE_EVERY_DAYS} * DAY;
  };
  const skip = ((me && me.getAttribute('data-skip')) || '').split(',').map((s) => s.trim()).filter(Boolean);
  const after = me && me.getAttribute('data-after');
  const free = () => {
    if (busy || document.hidden || window.top !== window || mode() === 'other') return false;
    const p = location.pathname;
    if (skip.some((s) => s.endsWith('$') ? p === s.slice(0, -1) : p === s || p.startsWith(s.endsWith('/') ? s : s + '/'))) return false;
    if (document.querySelector('dialog[open],[role="dialog"][data-state="open"],[aria-modal="true"]')) return false;
    return !(after && [...document.querySelectorAll(after)].some((n) => n.getClientRects().length));
  };
  // Espera a pessoa se situar; se houver uma janela aberta ou o aviso de cookies, tenta de novo depois.
  const watch = () => {
    let left = 200;
    const tick = () => {
      if (state === 'available' && due(Date.now()) && free()) { show(); return; }
      if (left-- > 0) setTimeout(tick, 3000);
    };
    setTimeout(tick, 5000);
  };

  // Página /app/install: mostra só o bloco deste navegador.
  let installer = null;
  const only = (name) => { for (const n of installer.querySelectorAll('[data-app-mode]')) n.hidden = n.getAttribute('data-app-mode') !== name; };
  const steps = () => only(mode() === 'prompt' ? 'ready' : mode());
  const setup = () => {
    installer = document.querySelector('[data-app-installer]');
    if (!installer) return;
    const go = installer.querySelector('[data-app-go]');
    const direct = () => prompt || (typeof navigator.install === 'function' && !android && !ios);
    const refresh = () => {
      if (state === 'inside') { location.replace(APP); return; }
      if (state === 'installed') { only('done'); return; }
      if (direct() || (android && chromium && !inapp) || mode() === 'desk') only('ready'); else steps();
    };
    refresh();
    window.addEventListener('gamepro-app', refresh);
    if (go) go.addEventListener('click', async () => {
      go.setAttribute('aria-busy', 'true');
      // O Android às vezes libera a instalação um instante depois de abrir a página.
      for (let i = 0; i < 12 && !direct(); i++) await new Promise((r) => setTimeout(r, 200));
      if (!(await native())) steps();
      go.removeAttribute('aria-busy');
    });
    const url = PAGE + '?lang=' + lang();
    const chrome = installer.querySelector('[data-app-chrome]');
    if (chrome) { if (android) chrome.href = 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end'; else chrome.hidden = true; }
    for (const b of installer.querySelectorAll('[data-app-copy]')) b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); b.textContent = b.getAttribute('data-app-copy'); } catch (e) { /* sem permissão */ }
    });
  };

  const api = { state, act, get label() { return label(); }, install: act };
  window.GameProApp = api;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (!own) return; // convite de um app antigo do próprio site: o único app agora é este
    prompt = e;
    // O navegador só oferece quando o app não está instalado neste perfil.
    disk.del('installed');
    if (state !== 'inside') { state = 'unknown'; set('available'); }
  });
  window.addEventListener('appinstalled', () => { if (own) installed(); });
  matchMedia('(display-mode: standalone)').addEventListener('change', (e) => { if (e.matches && inside()) { installed(); set('inside'); } });
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element && e.target.closest('[data-gp-app-install]');
    if (b) { e.preventDefault(); void act(); }
  });

  const start = () => {
    if (inside()) {
      disk.set('installed', String(Date.now()));
      set('inside');
      // Dentro do app, as outras áreas abrem na mesma janela.
      if (own) for (const a of document.querySelectorAll('a.chip-link[target],a.btn-launch[target]')) a.removeAttribute('target');
    } else {
      // Sinal guardado vale 60 dias: se a pessoa desinstalou, o botão volta sozinho.
      const at = Number(disk.get('installed'));
      set(at > 0 && Date.now() - at < 60 * DAY ? 'installed' : 'available');
      if (navigator.getInstalledRelatedApps) navigator.getInstalledRelatedApps().then((apps) => {
        if (apps.some((a) => a.platform === 'webapp' && [MANIFEST, APP].includes(a.url || a.id || ''))) installed();
      }).catch(() => {});
    }
    setup();
    paint();
    if (own && location.pathname.startsWith('/app') && 'serviceWorker' in navigator && isSecureContext)
      navigator.serviceWorker.register('/app/sw.js', { scope: '/app' }).catch(() => {});
    watch();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();`;

/**
 * Service worker do app: só o começo (/app). Nunca guarda página: sem internet, mostra o aviso; com internet, tudo
 * vem da rede. Login, conta e pagamentos ficam fora do alcance dele.
 */
export const appServiceWorker = (version: string, assets: string[]): string => `'use strict';
const CACHE = 'gamepro-app-${version}';
const OFFLINE = '/app/offline';
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE)
  .then((c) => c.addAll([OFFLINE, ...${JSON.stringify(assets)}].map((u) => new Request(u, { cache: 'reload' }))))
  .then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gamepro-app-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
  } else if (u.pathname.startsWith('/assets/')) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request).then((r) => r || Response.error())));
  }
});
`;
