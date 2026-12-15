import type { Locale } from '../identity/users.js';
import type { MessageKey } from '../i18n/messages.js';
import { LANGUAGE_NAMES, t } from '../i18n/messages.js';
import { LOCALES } from '../identity/users.js';
import { heroRadar, icon, stateIcon } from '../ui/art.js';
import { bt } from '../i18n/billing-messages.js';

export { ID_CSS } from '../ui/styles.js';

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
<link rel="stylesheet" href="/assets/id.css">
</head>
<body>
<a class="skip" href="#main">${lang.startsWith('pt') ? 'Ir para o conteúdo' : lang === 'es' ? 'Ir al contenido' : lang === 'fr' ? 'Aller au contenu' : 'Skip to content'}</a>
<div class="backdrop" aria-hidden="true"></div>
${content}
</body>
</html>`;
}

function topbar(locale: Locale): string {
  return `<header class="topbar">
  <a class="brand" href="/?lang=${encodeURIComponent(locale)}" aria-label="GamePro HUB ID"><img class="brand-logo" src="/assets/brand/gamepro-logo.png" alt="" width="130" height="28"><span class="brand-hub">HUB ID</span></a>
  <nav class="apps" aria-label="${tr(locale, 'ecosystem')}">
    <span class="chip">CS2 PRO</span><span class="chip">Academy</span><span class="chip">Community</span>
    <span class="chip"><span class="chip-dot" aria-hidden="true"></span>${tr(locale, 'statusOnline')}</span>
  </nav>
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
      `<a href="/?lang=${encodeURIComponent(code)}" hreflang="${escapeHtml(code)}" lang="${escapeHtml(code)}"${code === locale ? ' aria-current="true" class="active"' : ''}>${escapeHtml(LANGUAGE_NAMES[code])}</a>`,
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
