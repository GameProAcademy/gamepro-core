import { createHash } from 'node:crypto';
import type { Locale } from '../identity/users.js';
import { ID_CSS } from '../ui/styles.js';
import { ID_JS } from '../ui/script.js';
import type { MessageKey } from '../i18n/messages.js';
import { LANGUAGE_NAMES, t } from '../i18n/messages.js';
import { LOCALES } from '../identity/users.js';
import { heroRadar, icon, stateIcon } from '../ui/art.js';
import { bt } from '../i18n/billing-messages.js';
import { currentReturnPath } from '../lib/request-context.js';
import { countryName, countryOptions } from '../i18n/countries.js';

export { ID_CSS } from '../ui/styles.js';

/**
 * Versão (hash do conteúdo) no endereço do CSS e do JS: cada deploy que muda o arquivo muda a URL, então o
 * navegador nunca combina HTML novo com CSS/JS antigo guardado em cache.
 */
const CSS_VERSION = createHash('sha256').update(ID_CSS).digest('hex').slice(0, 12);
const JS_VERSION = createHash('sha256').update(ID_JS).digest('hex').slice(0, 12);

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
}

function tr(locale: Locale, key: MessageKey, vars?: Record<string, string>): string {
  return escapeHtml(t(locale, key, vars));
}

function document(title: string, lang: string, content: string): string {
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0f14">
<title>${escapeHtml(title === 'GamePro ID' ? title : `${title} · GamePro ID`)}</title>
<link rel="preload" href="/assets/fonts/chakra-petch-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/id.css?v=${CSS_VERSION}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/icon/favicon-32.png">
<link rel="apple-touch-icon" href="/assets/icon/apple-touch-icon.png">
<script src="/assets/id.js?v=${JS_VERSION}" defer></script>
</head>
<body>
<a class="skip" href="#main">${lang.startsWith('pt') ? 'Ir para o conteúdo' : lang === 'es' ? 'Ir al contenido' : lang === 'fr' ? 'Aller au contenu' : 'Skip to content'}</a>
<div class="backdrop" aria-hidden="true"></div>
${content}
</body>
</html>`;
}

/**
 * Seletor de idioma idêntico ao do CS2 PRO (gamepro.network, `LanguageSelector`): mesma ordem de idiomas,
 * mesmas bandeiras (flag-icons), gatilho com globo + bandeira + nome + seta, menu alinhado à direita com o
 * item atual marcado. Gatilho compacto (globo + bandeira + seta, nome só para leitores de tela), como no
 * cabeçalho do CS2 PRO. Funciona sem JS (`<details>`); /assets/id.js fecha ao clicar fora e com Esc.
 * A escolha vai para o cookie `gamepro_locale` (e para o perfil, se houver sessão).
 */
const SELECTOR_LOCALES: { value: Locale; flag: string }[] = [
  { value: 'pt-BR', flag: 'br' },
  { value: 'en', flag: 'us' },
  { value: 'es', flag: 'es' },
  { value: 'fr', flag: 'fr' },
  { value: 'pt-PT', flag: 'pt' },
];
const flagImg = (code: string) =>
  `<img class="flag" src="/assets/flags/${code}.svg" alt="" aria-hidden="true" width="640" height="480" decoding="async" draggable="false">`;
const GLOBE = `<svg class="lang-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>`;
const CHEVRON = `<svg class="lang-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;

export function languageSelector(locale: Locale): string {
  const current = SELECTOR_LOCALES.find((l) => l.value === locale) ?? SELECTOR_LOCALES[0];
  const next = encodeURIComponent(currentReturnPath());
  const label = tr(locale, 'language');
  const items = SELECTOR_LOCALES.map((l) => {
    const selected = l.value === locale;
    return `<a class="lang-item" role="option" aria-selected="${selected}" data-state="${selected ? 'checked' : 'unchecked'}" lang="${escapeHtml(l.value)}" hreflang="${escapeHtml(l.value)}" href="/locale/${encodeURIComponent(l.value)}?next=${next}"><span class="lang-check">${selected ? CHECK : ''}</span><span class="lang-item-text">${flagImg(l.flag)}${escapeHtml(LANGUAGE_NAMES[l.value])}</span></a>`;
  }).join('');
  return `<details class="lang-select"><summary class="lang-trigger" aria-label="${label}" aria-haspopup="listbox">${GLOBE}<span class="lang-value">${flagImg(current?.flag ?? 'br')}<span class="lang-label">${escapeHtml(LANGUAGE_NAMES[current?.value ?? 'pt-BR'])}</span></span>${CHEVRON}</summary><div class="lang-menu" role="listbox" aria-label="${label}">${items}</div></details>`;
}

function topbar(locale: Locale): string {
  return `<header class="topbar">
  <a class="brand" href="/?lang=${encodeURIComponent(locale)}" aria-label="GamePro HUB ID"><img class="brand-logo" src="/assets/brand/gamepro-logo.png" alt="" width="130" height="28"><span class="brand-hub">HUB ID</span></a>
  <div class="topbar-right"><nav class="apps" aria-label="${tr(locale, 'ecosystem')}">
    <span class="chip">CS2 PRO</span><span class="chip">Academy</span><span class="chip">Community</span>
    <span class="chip"><span class="chip-dot" aria-hidden="true"></span>${tr(locale, 'statusOnline')}</span>
  </nav>
  ${languageSelector(locale)}</div>
</header>`;
}

function footer(locale: Locale): string {
  return `<footer class="footer"><span>© ${tr(locale, 'footerRights')}</span><span class="secure">${icon('lock')}${tr(locale, 'secureNote')}</span></footer>`;
}

function hero(locale: Locale): string {
  return `<section class="hero" aria-labelledby="hero-title">
  ${heroRadar()}
  <span class="hero-tag" aria-hidden="true">GP-ID // TACTICAL GRID</span>
  <div class="hero-copy rise">
    <span class="eyebrow">${tr(locale, 'heroEyebrow')}</span>
    <h1 id="hero-title">${tr(locale, 'heroTitle')}<br><span class="accent">${tr(locale, 'heroTitleAccent')}</span></h1>
    <p class="hero-lead">${tr(locale, 'heroLead')}</p>
  </div>
  <div class="scorebar rise rise-2" aria-hidden="true">
    <span class="side ct">CT <span class="n">GP</span></span>
    <span class="mid">${tr(locale, 'round')} 01</span>
    <span class="side t">T <span class="n">ID</span></span>
  </div>
  <div class="features rise rise-3">
    <div class="feature"><div class="k">${icon('link')} ${tr(locale, 'featSsoTitle')}</div><p>${tr(locale, 'featSso')}</p></div>
    <div class="feature"><div class="k">${icon('shield')} ${tr(locale, 'featSecTitle')}</div><p>${tr(locale, 'featSec')}</p></div>
    <div class="feature"><div class="k">${icon('rank', 'rank')} ${tr(locale, 'featRankTitle')}</div><p>${tr(locale, 'featRank')}</p></div>
  </div>
</section>`;
}

/** Tela de autenticação: hero tático à esquerda, painel do formulário à direita (empilha no mobile). */
export function authPage(opts: { locale: Locale; title: string; panel: string }): string {
  return document(
    opts.title,
    opts.locale,
    `${topbar(opts.locale)}
<main id="main" class="split">
  ${hero(opts.locale)}
  <section class="panel hud-corners rise">${opts.panel}</section>
</main>
${footer(opts.locale)}`,
  );
}

/** Página inicial do GamePro ID (`/`): o que é, entrar/criar conta, onde funciona, idioma. */
export function homePage(locale: Locale): string {
  const l = encodeURIComponent(locale);
  const langs = LOCALES.map(
    (code) =>
      `<a href="/locale/${encodeURIComponent(code)}?next=%2F" hreflang="${escapeHtml(code)}" lang="${escapeHtml(code)}"${code === locale ? ' aria-current="true" class="active"' : ''}>${escapeHtml(LANGUAGE_NAMES[code])}</a>`,
  ).join('');
  const app = (name: string, key: MessageKey) =>
    `<li><span class="app-name">${escapeHtml(name)}</span><span class="app-desc">${tr(locale, key)}</span></li>`;
  return document(
    'GamePro ID',
    locale,
    `${topbar(locale)}
<main id="main" class="split">
  ${hero(locale)}
  <section class="panel hud-corners rise home" aria-labelledby="home-title">
    <div class="panel-head"><span class="eyebrow">${tr(locale, 'homeEyebrow')}</span>
      <h2 id="home-title">${tr(locale, 'homeTitle')}</h2><p>${tr(locale, 'homeLead')}</p></div>
    <div class="home-actions">
      <a class="btn" href="/login?lang=${l}">${tr(locale, 'signIn')}${icon('arrow', 'arrow')}</a>
      <a class="btn btn-ghost" href="/register?lang=${l}">${tr(locale, 'createAccount')}</a>
      <a class="home-link" href="/account?lang=${l}">${tr(locale, 'homeAccount')}</a>
    </div>
    <div class="home-block"><span class="eyebrow">${tr(locale, 'homeAppsTitle')}</span>
      <ul class="app-list">${app('CS2 PRO', 'homeAppCs2')}${app('GamePro Academy', 'homeAppAcademy')}${app('Community', 'homeAppCommunity')}</ul></div>
    <nav class="home-block lang-switch" aria-label="${tr(locale, 'homeLangTitle')}"><span class="eyebrow">${tr(locale, 'homeLangTitle')}</span><div class="langs">${langs}</div></nav>
  </section>
</main>
${footer(locale)}`,
  );
}

/** Tela de estado (erro, sucesso, informação), na mesma linguagem visual. */
export function statePage(opts: {
  locale: Locale;
  kind: 'success' | 'error' | 'info';
  heading: string;
  lead?: string;
  detail?: string;
  actions?: string;
}): string {
  const detail = opts.detail ? `<p class="hint"><code>${escapeHtml(opts.detail)}</code></p>` : '';
  const lead = opts.lead ? `<p class="hero-lead">${escapeHtml(opts.lead)}</p>` : '';
  return document(
    opts.heading,
    opts.locale,
    `${topbar(opts.locale)}
<main id="main" class="split split-state">
  <section class="panel hud-corners rise"><div class="state">${stateIcon(opts.kind)}<h1>${escapeHtml(opts.heading)}</h1>${lead}${detail}${opts.actions ?? ''}</div></section>
  ${hero(opts.locale)}
</main>
${footer(opts.locale)}`,
  );
}

/** Painel da conta: navegação lateral + conteúdo amplo (empilha no mobile). */
export function accountPage(opts: {
  locale: Locale;
  active: 'overview' | 'security' | 'subscription';
  title: string;
  content: string;
  signOutHref: string;
}): string {
  const l = encodeURIComponent(opts.locale);
  const item = (
    key: 'overview' | 'security',
    href: string,
    label: MessageKey,
    ic: 'rank' | 'shield',
  ) =>
    `<a class="nav-item${opts.active === key ? ' active' : ''}" href="${href}?lang=${l}"${opts.active === key ? ' aria-current="page"' : ''}>${icon(ic)}${tr(opts.locale, label)}</a>`;
  return document(
    opts.title,
    opts.locale,
    `${topbar(opts.locale)}
<main id="main" class="account">
  <nav class="side-nav panel" aria-label="${tr(opts.locale, 'accountTitle')}">
    <span class="eyebrow">${tr(opts.locale, 'accountTitle')}</span>
    ${item('overview', '/account', 'navOverview', 'rank')}
    ${item('security', '/account/security', 'navSecurity', 'shield')}
    <a class="nav-item${opts.active === 'subscription' ? ' active' : ''}" href="/account/subscription?lang=${l}"${opts.active === 'subscription' ? ' aria-current="page"' : ''}>${icon('link')}${escapeHtml(bt(opts.locale, 'nav'))}</a>
    <a class="nav-item" href="${escapeHtml(opts.signOutHref)}">${icon('arrow')}${tr(opts.locale, 'signOut')}</a>
  </nav>
  <section class="panel hud-corners rise account-content">${opts.content}</section>
</main>
${footer(opts.locale)}`,
  );
}

/** Página simples (compatibilidade): mesmo shell, conteúdo livre num painel. */
export function page(title: string, body: string, lang: Locale = 'pt-BR'): string {
  return document(
    title,
    lang,
    `${topbar(lang)}<main id="main" class="compact"><section class="panel hud-corners rise">${body}</section></main>${footer(lang)}`,
  );
}

export function alertBox(kind: 'error' | 'success' | 'info', text: string): string {
  const ic = kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info';
  return `<div class="alert alert-${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${icon(ic)}<span>${escapeHtml(text)}</span></div>`;
}

export function primaryButton(label: string): string {
  return `<button class="btn" type="submit">${escapeHtml(label)}${icon('arrow', 'arrow')}</button>`;
}

/** Shell do Admin (pt-BR, interno): mesma identidade visual, navegação lateral própria. */
export function adminPage(opts: {
  title: string;
  active: string;
  nav: { key: string; href: string; label: string }[];
  content: string;
  user: string;
}): string {
  const items = opts.nav
    .map(
      (n) =>
        `<a class="nav-item${opts.active === n.key ? ' active' : ''}" href="${escapeHtml(n.href)}"${opts.active === n.key ? ' aria-current="page"' : ''}>${escapeHtml(n.label)}</a>`,
    )
    .join('\n    ');
  return document(
    opts.title,
    'pt-BR',
    `${topbar('pt-BR')}
<main id="main" class="admin">
  <nav class="side-nav panel" aria-label="Admin">
    <span class="eyebrow">Admin · Billing</span>
    ${items}
    <span class="hint mono">${escapeHtml(opts.user)}</span>
    <a class="nav-item" href="/oauth/logout?client_id=gamepro-account">${icon('arrow')}Sair</a>
  </nav>
  <section class="panel admin-content">${opts.content}</section>
</main>
${footer('pt-BR')}`,
  );
}

/**
 * Senha + repetir senha lado a lado, com barra de força e requisitos (preenchidos ao vivo por /assets/id.js;
 * sem JS, a barra fica oculta e o servidor valida). Requisito mínimo: 8 caracteres.
 */
export function passwordFields(locale: Locale, labelKey: MessageKey = 'password'): string {
  const levels = JSON.stringify([
    '',
    t(locale, 'pwLevel1'),
    t(locale, 'pwLevel2'),
    t(locale, 'pwLevel3'),
    t(locale, 'pwLevel4'),
  ]);
  const rule = (key: string, label: MessageKey) =>
    `<li data-rule="${key}"><span class="rule-dot" aria-hidden="true"></span>${tr(locale, label)}</li>`;
  return `<div class="pw-grid">
  <div class="field"><label for="password">${tr(locale, labelKey)}</label>
  <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="128" aria-describedby="pw-hint"></div>
  <div class="field"><label for="passwordConfirm">${tr(locale, 'passwordConfirm')}</label>
  <input id="passwordConfirm" name="passwordConfirm" type="password" autocomplete="new-password" required minlength="8" maxlength="128"></div>
</div>
<p class="hint pw-mismatch" data-mismatch hidden role="alert">${tr(locale, 'passwordMismatch')}</p>
<div class="pw-meter" data-password-meter data-level="0" data-labels="${escapeHtml(levels)}" hidden>
  <div class="meter-track"><div class="meter-fill"></div></div>
  <span class="meter-label" aria-live="polite"></span>
  <ul class="pw-rules">${rule('length', 'pwRuleLength')}${rule('case', 'pwRuleCase')}${rule('digit', 'pwRuleDigit')}${rule('symbol', 'pwRuleSymbol')}${rule('long', 'pwRuleLong')}</ul>
</div>
<span class="hint" id="pw-hint">${tr(locale, 'passwordHint')}</span>`;
}

/** Campo de país: `<select>` nativo (funciona sem JS) que /assets/id.js troca por busca com bandeiras. */
export function countryField(locale: Locale, selected?: string | null, id = 'country'): string {
  return `<div class="field"><label for="${id}">${tr(locale, 'countryLabel')}</label>
  <select id="${id}" name="country" autocomplete="country" data-flag-select data-search="${tr(locale, 'countrySearch')}"><option value="">—</option>${countryOptions(locale, selected)}</select></div>`;
}

/** Bandeira (SVG) + nome do país no idioma da página. */
export function countryLabel(locale: Locale, code: string): string {
  return `<span class="country-name"><img class="flag" src="/assets/flags/${escapeHtml(code.toLowerCase())}.svg" alt="" aria-hidden="true" width="640" height="480">${escapeHtml(countryName(code, locale))}</span>`;
}
