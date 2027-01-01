import { createHash } from 'node:crypto';
import type { Locale } from '../identity/users.js';
import { ID_CSS } from '../ui/styles.js';
import { ID_JS } from '../ui/script.js';
import { APP_JS } from '../webapp/client.js';
import { at } from '../webapp/texts.js';
import type { MessageKey } from '../i18n/messages.js';
import { LANGUAGE_NAMES, t } from '../i18n/messages.js';
import { heroRadar, hexAvatar, icon, stateIcon, type Icon } from '../ui/art.js';
import { bt } from '../i18n/billing-messages.js';
import { currentReturnPath, currentViewer } from '../lib/request-context.js';
import { countryName, countryOptions } from '../i18n/countries.js';
import { UI as BONUS_UI, pick as pickBonus } from '../bonus/content.js';
import { ADMIN_NAV } from '../admin/nav.js';

export { ID_CSS } from '../ui/styles.js';

/**
 * Versão (hash do conteúdo) no endereço do CSS e do JS: cada deploy que muda o arquivo muda a URL, então o
 * navegador nunca combina HTML novo com CSS/JS antigo guardado em cache.
 */
export const CSS_VERSION = createHash('sha256').update(ID_CSS).digest('hex').slice(0, 12);
const APP_JS_VERSION = createHash('sha256').update(APP_JS).digest('hex').slice(0, 12);
export const JS_VERSION = createHash('sha256').update(ID_JS).digest('hex').slice(0, 12);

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

export function pageDocument(
  title: string,
  lang: string,
  content: string,
  variant?: 'app',
  refreshTo?: string,
  refreshSeconds = 3,
): string {
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0f14">
${refreshTo ? `<meta http-equiv="refresh" content="${refreshSeconds};url=${escapeHtml(refreshTo)}">` : ''}
<title>${escapeHtml(title === 'GamePro ID' ? title : `${title} · GamePro ID`)}</title>
<link rel="preload" href="/assets/fonts/chakra-petch-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/id.css?v=${CSS_VERSION}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/icon/favicon-32.png">
<link rel="apple-touch-icon" href="/assets/icon/apple-touch-icon.png">
<link rel="manifest" href="/app.webmanifest">
<script src="/assets/id.js?v=${JS_VERSION}" defer></script>
<script src="/assets/app.js?v=${APP_JS_VERSION}" data-skip="/app,/interaction,/welcome,/checkout,/account/password,/account/verify-email" defer></script>
</head>
<body${variant === 'app' ? ' class="app"' : ''}>
<a class="skip" href="#main">${lang.startsWith('pt') ? 'Ir para o conteúdo' : lang === 'es' ? 'Ir al contenido' : lang === 'fr' ? 'Aller au contenu' : 'Skip to content'}</a>
<div class="backdrop" aria-hidden="true">${variant === 'app' ? '<span class="bg-grid"></span><span class="bg-radar"></span><span class="bg-scan"></span><span class="bg-noise"></span>' : ''}</div>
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

/** Atalhos do ecossistema no topo (abrem em nova guia). Insights, Academy e Lobby não são traduzidos (marca). */
const ECOSYSTEM_LINKS: { href: string; label: string; key?: MessageKey }[] = [
  { href: 'https://gamepro.network/', label: 'Insights' },
  { href: 'https://gamepro.network/', label: 'Times', key: 'topTeams' },
  { href: 'https://gamepro.academy/', label: 'Academy' },
  { href: 'https://lobby.gamepro.gg/', label: 'Lobby' },
];

function topbar(locale: Locale): string {
  return `<header class="topbar">
  <a class="brand" href="/?lang=${encodeURIComponent(locale)}" aria-label="GamePro HUB ID"><img class="brand-logo" src="/assets/brand/gamepro-logo.png" alt="" width="130" height="28"><span class="brand-hub">HUB ID</span></a>
  <div class="topbar-right"><nav class="apps" aria-label="${tr(locale, 'ecosystem')}">
    ${ECOSYSTEM_LINKS.map(
      (x) =>
        `<a class="chip chip-link" href="${x.href}" target="_blank" rel="noopener noreferrer">${x.key ? tr(locale, x.key) : x.label}</a>`,
    ).join('')}
    <span class="chip"><span class="chip-dot" aria-hidden="true"></span>${tr(locale, 'statusOnline')}</span>
  </nav>
  <button class="chip app-chip" type="button" data-gp-app-install hidden>${icon('download')}<span data-gp-app-label>${escapeHtml(at(locale, 'menu'))}</span></button>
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
  return pageDocument(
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
  const app = (name: string, key: MessageKey) =>
    `<li><span class="app-name">${escapeHtml(name)}</span><span class="app-desc">${tr(locale, key)}</span></li>`;
  return pageDocument(
    'GamePro ID',
    locale,
    `${topbar(locale)}
<main id="main" class="split">
  ${hero(locale)}
  <section class="panel hud-corners rise home" aria-labelledby="home-title">
    <div class="panel-head"><span class="eyebrow">${tr(locale, 'homeEyebrow')}</span>
      <h2 id="home-title">${tr(locale, 'homeTitle')}</h2><p>${tr(locale, 'homeLead')}</p></div>
    <div class="home-actions">
      <a class="btn" href="/login?lang=${l}" data-swap-login>${tr(locale, 'signIn')}${icon('arrow', 'arrow')}</a>
      <a class="btn btn-ghost" href="/register?lang=${l}">${tr(locale, 'createAccount')}</a>
      <a class="home-link" href="/account?lang=${l}">${tr(locale, 'homeAccount')}</a>
    </div>
    <div class="home-block"><span class="eyebrow">${tr(locale, 'homeAppsTitle')}</span>
      <ul class="app-list">${app('Insights', 'homeAppInsights')}${app(t(locale, 'topTeams'), 'homeAppTeams')}${app('Academy', 'homeAppAcademy')}${app('Lobby', 'homeAppLobby')}</ul></div>
  </section>
</main>
${footer(locale)}`,
  );
}

/** Botão "Entrar novamente": volta à página inicial, onde o login abre no mesmo lugar. */
export function signInAgainButton(locale: Locale): string {
  return `<div class="state-actions"><a class="btn" href="/?lang=${encodeURIComponent(locale)}">${tr(locale, 'signInAgain')}${icon('arrow', 'arrow')}</a></div>`;
}

/** Tela de estado (erro, sucesso, informação), na mesma linguagem visual. */
export function statePage(opts: {
  locale: Locale;
  kind: 'success' | 'error' | 'info';
  heading: string;
  lead?: string;
  detail?: string;
  actions?: string;
  /** Volta sozinha para a plataforma de origem em 3 s (também há o botão). */
  returnTo?: { name: string; url: string } | null;
  /** Segue sozinha para outro endereço do próprio ID depois de alguns segundos (o botão vem em actions). */
  redirect?: { url: string; seconds: number };
}): string {
  const detail = opts.detail ? `<p class="hint"><code>${escapeHtml(opts.detail)}</code></p>` : '';
  const lead = opts.lead ? `<p class="hero-lead">${escapeHtml(opts.lead)}</p>` : '';
  // Sem ação definida (erro, sessão expirada, saída concluída): botão para entrar de novo pela página inicial.
  const back = opts.returnTo
    ? `<p class="hint" role="status">${tr(opts.locale, 'returningToApp', { app: opts.returnTo.name })}</p><div class="state-actions"><a class="btn" href="${escapeHtml(opts.returnTo.url)}" data-return-to-app>${tr(opts.locale, 'backToAppNamed', { app: opts.returnTo.name })}${icon('arrow', 'arrow')}</a></div>`
    : '';
  const actions = back || (opts.actions ?? signInAgainButton(opts.locale));
  return pageDocument(
    opts.heading,
    opts.locale,
    `${topbar(opts.locale)}
<main id="main" class="split split-state">
  <section class="panel hud-corners rise"><div class="state">${stateIcon(opts.kind)}<h1>${escapeHtml(opts.heading)}</h1>${lead}${detail}${actions}</div></section>
  ${hero(opts.locale)}
</main>
${footer(opts.locale)}`,
    undefined,
    opts.returnTo?.url ?? opts.redirect?.url,
    opts.returnTo ? 3 : (opts.redirect?.seconds ?? 3),
  );
}

/**
 * Seção ativa do painel: 'overview' | 'security' | 'subscription' ou a chave de um item do menu da equipe
 * (admin/nav.ts), como 'members' ou 'billing.customers'.
 */
export type AccountSection = string;

/** Cartão do jogador no topo da barra lateral (dados do usuário logado nesta requisição). */
function playerCard(locale: Locale): string {
  const v = currentViewer();
  if (!v) return '';
  const steps = [v.emailVerified, v.mfa, Boolean(v.country)].filter(Boolean).length;
  const pct = Math.round((steps / 3) * 100);
  const flag = v.country
    ? `<img class="flag" src="/assets/flags/${escapeHtml(v.country.toLowerCase())}.svg" alt="" aria-hidden="true" width="640" height="480">`
    : '';
  return `<section class="player-card panel" aria-label="${tr(locale, 'playerCard')}">
  <div class="pc-top">${hexAvatar(v.displayName, 'lg', v.photo)}<div class="pc-id"><strong class="pc-name">${escapeHtml(v.displayName)}</strong>
  <span class="pc-meta">${flag}<span class="presence"><i aria-hidden="true"></i>${tr(locale, 'presenceOnline')}</span></span></div></div>
  <button class="gp-chip" type="button" data-copy="${escapeHtml(v.publicId)}" data-copied="${tr(locale, 'copied')}" aria-label="${tr(locale, 'copyId')}: ${escapeHtml(v.publicId)}"><span class="gp-chip-k">ID</span><code>${escapeHtml(v.publicId)}</code>${icon('copy')}</button>
  <div class="xp" title="${tr(locale, 'profileHint')}"><div class="xp-head"><span>${tr(locale, 'profileLevel')}</span><b>${pct}%</b></div><div class="xp-track"><div class="xp-fill xp-${pct}"></div></div></div>
</section>`;
}

export function accountPage(opts: {
  locale: Locale;
  active: AccountSection;
  title: string;
  content: string;
  signOutHref: string;
}): string {
  const l = encodeURIComponent(opts.locale);
  const v = currentViewer();
  const withLang = (href: string) => `${href}${href.includes('?') ? '&' : '?'}lang=${l}`;
  const item = (key: AccountSection, href: string, label: string, ic: Icon, sub = false) =>
    `<a class="nav-item${sub ? ' nav-child' : ''}${opts.active === key ? ' active' : ''}" href="${withLang(href)}"${opts.active === key ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
  const allowed = new Set(v?.nav ?? []);
  const groups = ADMIN_NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => allowed.has(i.key)),
  })).filter((g) => g.items.length);
  // Administração: itens diretos; Cobrança e Sistema: submenus que abrem sozinhos na seção ativa.
  const staff = groups.length
    ? `<span class="eyebrow nav-group">${tr(opts.locale, 'navAdmin')}</span>
    ${groups
      .map((g) => {
        const links = g.items.map((i) => item(i.key, i.href, i.label(), i.icon, g.key !== 'admin'));
        if (g.key === 'admin') return links.join('\n    ');
        const open = g.items.some((i) => i.key === opts.active);
        return `<details class="nav-sub"${open ? ' open' : ''}><summary class="nav-item nav-parent${open ? ' has-active' : ''}">${icon(g.icon)}<span>${g.label()}</span>${icon('chevron', 'nav-caret')}</summary><div class="nav-children">${links.join('')}</div></details>`;
      })
      .join('\n    ')}`
    : '';
  return pageDocument(
    opts.title,
    opts.locale,
    `${topbar(opts.locale)}
<main id="main" class="account">
  <aside class="side">
    ${playerCard(opts.locale)}
    <nav class="side-nav panel" aria-label="${tr(opts.locale, 'accountTitle')}">
    <span class="eyebrow nav-group">${tr(opts.locale, 'accountTitle')}</span>
    ${item('overview', '/account', tr(opts.locale, 'navOverview'), 'target')}
    ${item('security', '/account/security', tr(opts.locale, 'navSecurity'), 'shield')}
    ${item('platforms', '/account/platforms', tr(opts.locale, 'navPlatforms'), 'layers')}
    ${item('subscription', '/account/subscription', escapeHtml(bt(opts.locale, 'nav')), 'card')}
    ${item('bonus', '/account/bonus', escapeHtml(pickBonus(BONUS_UI.nav, opts.locale)), 'gift')}
    <button class="nav-item" type="button" data-gp-app-install hidden>${icon('download')}<span data-gp-app-label>${escapeHtml(at(opts.locale, 'menu'))}</span></button>
    ${staff}
    <a class="nav-item nav-exit" href="${escapeHtml(opts.signOutHref)}">${icon('power')}<span>${tr(opts.locale, 'signOut')}</span></a>
  </nav>
  </aside>
  <section class="panel hud-corners account-content stagger">${opts.content}</section>
</main>
${footer(opts.locale)}`,
    'app',
  );
}

/** Página simples (compatibilidade): mesmo shell, conteúdo livre num painel. */
export function page(title: string, body: string, lang: Locale = 'pt-BR'): string {
  return pageDocument(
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

/**
 * Campo de senha com botão de mostrar/ocultar (o botão só aparece com JS; sem JS é um campo comum).
 */
export function passwordInput(
  locale: Locale,
  attrs: {
    id: string;
    name: string;
    autocomplete: string;
    minlength?: number;
    maxlength: number;
    describedby?: string;
  },
): string {
  return `<div class="pw-wrap"><input id="${attrs.id}" name="${attrs.name}" type="password" autocomplete="${attrs.autocomplete}" required${attrs.minlength ? ` minlength="${attrs.minlength}"` : ''} maxlength="${attrs.maxlength}"${attrs.describedby ? ` aria-describedby="${attrs.describedby}"` : ''}>
  <button class="pw-reveal" type="button" data-reveal="${attrs.id}" aria-controls="${attrs.id}" aria-pressed="false" aria-label="${tr(locale, 'showPassword')}" data-show="${tr(locale, 'showPassword')}" data-hide="${tr(locale, 'hidePassword')}" hidden>${icon('eye', 'eye-on')}${icon('eyeOff', 'eye-off')}</button></div>`;
}

/**
 * Senha + repetir senha lado a lado, com barra de força (preenchida ao vivo por /assets/id.js; sem JS,
 * a barra fica oculta e o servidor valida). Abaixo da barra aparecem só os requisitos que ainda faltam.
 * Requisito mínimo: 8 caracteres.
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
  ${passwordInput(locale, { id: 'password', name: 'password', autocomplete: 'new-password', minlength: 8, maxlength: 128, describedby: 'pw-hint' })}</div>
  <div class="field"><label for="passwordConfirm">${tr(locale, 'passwordConfirm')}</label>
  ${passwordInput(locale, { id: 'passwordConfirm', name: 'passwordConfirm', autocomplete: 'new-password', minlength: 8, maxlength: 128 })}</div>
</div>
<p class="hint pw-mismatch" data-mismatch hidden role="alert">${tr(locale, 'passwordMismatch')}</p>
<div class="pw-meter" data-password-meter data-level="0" data-labels="${escapeHtml(levels)}" hidden>
  <div class="meter-track"><div class="meter-fill"></div></div>
  <span class="meter-label" aria-live="polite"></span>
  <ul class="pw-rules" data-rules hidden>${rule('length', 'pwRuleLength')}${rule('case', 'pwRuleCase')}${rule('digit', 'pwRuleDigit')}${rule('symbol', 'pwRuleSymbol')}</ul>
</div>
<span class="hint" id="pw-hint">${tr(locale, 'passwordHint')}</span>`;
}

/** Nome completo (vai para todas as plataformas) + Nick no jogo (usado no Insights, Academy…). */
export function nameFields(
  locale: Locale,
  values: { name?: string | null; nick?: string | null } = {},
): string {
  return `<div class="field"><label for="displayName">${tr(locale, 'fullName')}</label>
  <input id="displayName" name="displayName" autocomplete="name" required maxlength="80" value="${escapeHtml(values.name ?? '')}"></div>
  <div class="field"><label for="gameNick">${tr(locale, 'gameNick')}</label>
  <input id="gameNick" name="gameNick" autocomplete="nickname" required minlength="2" maxlength="32" spellcheck="false" value="${escapeHtml(values.nick ?? '')}" aria-describedby="nick-hint">
  <span class="hint" id="nick-hint">${tr(locale, 'gameNickHint')}</span></div>`;
}

/** "Concordo com os Termos de Uso e Privacidade", com link em "Termos de Uso" e em "Privacidade". */
export function termsCheck(locale: Locale): string {
  const link = (href: string, key: MessageKey) =>
    `<a href="${href}" target="_blank" rel="noopener">${tr(locale, key)}</a>`;
  const sentence = tr(locale, 'termsSentence')
    .replace('{terms}', link('https://gamepro.network/terms', 'termsWord'))
    .replace('{privacy}', link('https://gamepro.network/privacy', 'privacyWord'));
  return `<label class="check"><input type="checkbox" name="terms" value="on" checked required> <span>${sentence}</span></label>`;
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

/** Cabeçalho de página interna: rótulo tático, título neon e linha de varredura. */
export function hudHead(eyebrow: string, title: string, sub?: string, tag?: string): string {
  return `<header class="hud-head">
  <span class="eyebrow">${escapeHtml(eyebrow)}</span>
  <h1 class="neon-title">${escapeHtml(title)}</h1>
  ${sub ? `<p class="hud-sub">${sub}</p>` : ''}
  ${tag ? `<span class="callout" aria-hidden="true">${escapeHtml(tag)}</span>` : ''}
  <span class="scanline" aria-hidden="true"></span>
</header>`;
}

/** Faixa de indicadores (estilo placar/HUD). `value` já vem em HTML seguro. */
export function statTiles(
  items: { icon: Icon; label: string; value: string; tone?: 'ok' | 'warn' | 'ct' | 't' }[],
): string {
  return `<div class="stat-tiles">${items
    .map(
      (i) =>
        `<div class="stat-tile${i.tone ? ` tone-${i.tone}` : ''}"><span class="st-icon">${icon(i.icon)}</span><span class="st-k">${escapeHtml(i.label)}</span><span class="st-v">${i.value}</span></div>`,
    )
    .join('')}</div>`;
}

/** Bloco de conteúdo com ícone e rótulo de canto (callout de mapa). */
export function hudCard(
  title: string,
  body: string,
  opts: { icon?: Icon; tag?: string; id?: string } = {},
): string {
  const id = opts.id && /^[a-z][a-z0-9-]*$/.test(opts.id) ? ` id="${opts.id}"` : '';
  return `<section class="card-block hud-card"${id}>
  <div class="hc-head">${opts.icon ? `<span class="hc-icon">${icon(opts.icon)}</span>` : ''}<h2>${escapeHtml(title)}</h2>${opts.tag ? `<span class="hc-tag">${escapeHtml(opts.tag)}</span>` : ''}</div>
  ${body}
</section>`;
}
