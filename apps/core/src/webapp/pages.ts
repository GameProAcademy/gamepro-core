import type { Locale } from '../identity/users.js';
import { escapeHtml, languageSelector, pageDocument } from '../interaction/html.js';
import { hexAvatar, icon } from '../ui/art.js';
import { at, type AppText } from './texts.js';

export type AreaKey = 'insights' | 'academy' | 'lobby' | 'account' | 'bonus';

export interface Area {
  key: AreaKey;
  name: string;
  /** open = entra direto · pass = falta o Passe (no bônus, o anual) · inactive = a própria pessoa desligou */
  state: 'open' | 'pass' | 'inactive';
  href: string;
}

const tr = (l: Locale, k: AppText, v?: Record<string, string>) => escapeHtml(at(l, k, v));
const stroke = (d: string) =>
  `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

/** Um desenho por área: mira com gráfico, capelo, balões de conversa, placa de identificação e presente. */
const ART: Record<AreaKey, string> = {
  insights: stroke(
    '<circle cx="24" cy="24" r="15"/><path d="M24 4v9M24 35v9M4 24h9M35 24h9"/><path d="M18 28v-4M24 28v-9M30 28v-6"/>',
  ),
  academy: stroke(
    '<path d="M3 19 24 9l21 10-21 10z"/><path d="M12 24v9c0 3 6 6 12 6s12-3 12-6v-9"/><path d="M42 21v11"/>',
  ),
  lobby: stroke(
    '<path d="M5 9h25v16H17l-7 6v-6H5z"/><path d="M36 18h7v16h-4v6l-7-6H20v-3"/><path d="M12 17h.1M18 17h.1M24 17h.1"/>',
  ),
  account: stroke(
    '<path d="M24 4 41 14v20L24 44 7 34V14z"/><circle cx="24" cy="20" r="5"/><path d="M15 33c1.5-5 5-7 9-7s7.5 2 9 7"/>',
  ),
  bonus: stroke(
    '<path d="M8 23h32v19H8zM5 14h38v9H5zM24 14v28"/><path d="M24 14c-3-9-14-9-13-3 .5 3 6 3 13 3zM24 14c3-9 14-9 13-3-.5 3-6 3-13 3z"/>',
  ),
};

function bar(locale: Locale, right = ''): string {
  return `<header class="topbar">
  <a class="brand" href="/app" aria-label="${tr(locale, 'pageTitle')}"><img class="brand-logo" src="/assets/brand/gamepro-logo.png" alt="" width="130" height="28"><span class="brand-hub">APP</span></a>
  <div class="topbar-right">${languageSelector(locale)}${right}</div>
</header>`;
}

/** Segunda tela do app: escolher a área. */
export function hubPage(opts: {
  locale: Locale;
  name: string;
  photo?: string | null;
  areas: Area[];
  signOutHref: string;
}): string {
  const l = opts.locale;
  const first = opts.name.trim().split(/\s+/)[0] ?? opts.name;
  const card = (a: Area, i: number) => {
    const note =
      a.state === 'pass'
        ? `<span class="area-note">${icon('lock')}${tr(l, a.key === 'bonus' ? 'needsYearly' : 'needsPass')}</span>`
        : a.state === 'inactive'
          ? `<span class="area-note">${icon('power')}${tr(l, 'inactive')}</span>`
          : '';
    const closed = a.key === 'bonus' ? 'seeBonus' : 'seePlans';
    const cta = a.state === 'pass' ? closed : a.state === 'inactive' ? 'reactivate' : 'enter';
    return `<li class="area area-${a.key} area-i${i}"><a href="${escapeHtml(a.href)}" data-gp-area="${a.key}" data-area-state="${a.state}">
    <span class="area-art">${ART[a.key]}</span>
    <span class="area-copy"><strong>${escapeHtml(a.name)}</strong><span>${tr(l, a.key)}</span>${note}</span>
    <span class="area-go">${tr(l, cta)}${icon('arrow', 'arrow')}</span></a></li>`;
  };
  return pageDocument(
    at(l, 'pageTitle'),
    l,
    `${bar(l, `<a class="hub-me" href="/account?lang=${encodeURIComponent(l)}" aria-label="${tr(l, 'accountName')}">${hexAvatar(opts.name, 'sm', opts.photo)}</a>`)}
<main id="main" class="hub">
  <div class="hub-head rise"><span class="eyebrow">${tr(l, 'hubEyebrow')}</span><h1>${tr(l, 'hubTitle', { name: first })}</h1></div>
  <ul class="areas">${opts.areas.map(card).join('')}</ul>
  <div class="hub-foot"><button class="btn btn-ghost" type="button" data-gp-app-install data-gp-app-only-install hidden>${icon('download')}<span data-gp-app-label>${tr(l, 'menu')}</span></button><a class="hub-out" href="${escapeHtml(opts.signOutHref)}">${tr(l, 'signOut')}</a></div>
</main>`,
    'app',
  );
}

/** Página de instalação: um botão. O script mostra só o bloco que serve para este navegador. */
export function installPage(opts: { locale: Locale; back?: string | undefined }): string {
  const l = opts.locale;
  const steps = (mode: string, keys: AppText[]) =>
    `<div data-app-mode="${mode}" hidden><h2>${tr(l, 'stepsTitle')}</h2><ol class="app-steps">${keys.map((k) => `<li>${tr(l, k)}</li>`).join('')}</ol></div>`;
  const chip = (k: AreaKey, name: string) =>
    `<li class="area-${k}">${ART[k]}<span>${name}</span></li>`;
  return pageDocument(
    at(l, 'pageTitle'),
    l,
    `${bar(l)}
<main id="main" class="app-install">
  <section class="panel hud-corners rise" data-app-installer>
    <img class="app-icon" src="/assets/icon/app-192.png" alt="" width="96" height="96">
    <h1>${tr(l, 'pageTitle')}</h1>
    <p class="hero-lead">${tr(l, 'pageLead')}</p>
    <ul class="app-chips">${chip('insights', 'Insights')}${chip('academy', 'Academy')}${chip('lobby', 'Lobby')}${chip('account', 'GamePro ID')}</ul>
    <div data-app-mode="ready"><button class="btn app-go" type="button" data-app-go><span class="app-go-idle">${tr(l, 'installNow')}</span><span class="app-go-busy">${tr(l, 'installing')}</span></button><p class="hint">${tr(l, 'promptHint')}</p></div>
    <div data-app-mode="done" hidden><h2>${tr(l, 'doneTitle')}</h2><p class="hint">${tr(l, 'doneLead')}</p><a class="btn app-go" href="/app">${tr(l, 'open')}</a></div>
    ${steps('ios', ['ios1', 'ios2', 'ios3'])}
    ${steps('mac', ['mac1', 'mac2', 'mac3'])}
    ${steps('desk', ['desk1', 'desk2', 'desk3'])}
    ${steps('android', ['android1', 'android2', 'android3'])}
    <div data-app-mode="inapp" hidden><p class="hint">${tr(l, 'inapp')}</p><a class="btn app-go" href="#" data-app-chrome>${tr(l, 'openChrome')}</a><button class="btn btn-ghost" type="button" data-app-copy="${tr(l, 'copied')}">${tr(l, 'copyLink')}</button></div>
    <div data-app-mode="other" hidden><p class="hint">${tr(l, 'other')}</p><button class="btn" type="button" data-app-copy="${tr(l, 'copied')}">${tr(l, 'copyLink')}</button></div>
    ${opts.back ? `<a class="hub-out" href="${escapeHtml(opts.back)}">${tr(l, 'back')}</a>` : ''}
  </section>
</main>`,
    'app',
  );
}

/** Guardada pelo service worker: é o que aparece ao abrir o app sem internet. */
export function offlinePage(locale: Locale): string {
  return pageDocument(
    at(locale, 'offlineTitle'),
    locale,
    `<main id="main" class="app-install"><section class="panel hud-corners"><h1>${tr(locale, 'offlineTitle')}</h1><p class="hero-lead">${tr(locale, 'offlineLead')}</p><a class="btn app-go" href="/app">${tr(locale, 'retry')}</a></section></main>`,
    'app',
  );
}
