/**
 * Moldura de tela cheia das ferramentas dos bônus (dono, 02/01/2027): documento próprio, sem o menu nem o cabeçalho do
 * GamePro ID. Só a barra com voltar, nome e tela cheia. CSS e JavaScript próprios (/assets/bonus.css e /assets/bonus.js).
 * Todo o texto sai do servidor; o JavaScript só lê `data-t`.
 */
import { createHash } from 'node:crypto';
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { BONUS_JS } from './client.js';
import type { Guide } from './guide.js';
import { BONUS_CSS } from './styles.js';

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const JS_VERSION = hash(BONUS_JS);
const CSS_VERSION = hash(BONUS_CSS);

const SHELL = {
  back: ['Voltar', 'Voltar', 'Back', 'Volver', 'Retour'],
  full: ['Tela cheia', 'Ecrã inteiro', 'Full screen', 'Pantalla completa', 'Plein écran'],
  exit: [
    'Sair da tela cheia',
    'Sair do ecrã inteiro',
    'Exit full screen',
    'Salir de pantalla completa',
    'Quitter le plein écran',
  ],
  guideWhat: ['O que é', 'O que é', 'What it is', 'Qué es', 'C’est quoi'],
  guideWhy: [
    'Para que serve',
    'Para que serve',
    'What it’s for',
    'Para qué sirve',
    'À quoi ça sert',
  ],
  guideSteps: ['Como usar', 'Como usar', 'How to use it', 'Cómo usarlo', 'Comment l’utiliser'],
  guideGo: [
    'Entendi, começar',
    'Percebi, começar',
    'Got it, let’s go',
    'Entendido, empezar',
    'Compris, commencer',
  ],
  guideOpen: [
    'Como funciona',
    'Como funciona',
    'How it works',
    'Cómo funciona',
    'Comment ça marche',
  ],
  close: ['Fechar', 'Fechar', 'Close', 'Cerrar', 'Fermer'],
  copied: ['Copiado', 'Copiado', 'Copied', 'Copiado', 'Copié'],
  saved: [
    'O que você preenche fica salvo só neste navegador.',
    'O que preenche fica guardado só neste navegador.',
    'What you fill in is saved only in this browser.',
    'Lo que completas se guarda solo en este navegador.',
    'Vos données sont enregistrées uniquement dans ce navigateur.',
  ],
  noJs: [
    'Ative o JavaScript do navegador para usar esta ferramenta.',
    'Ative o JavaScript do navegador para usar esta ferramenta.',
    'Turn on JavaScript in your browser to use this tool.',
    'Activa JavaScript en tu navegador para usar esta herramienta.',
    'Activez JavaScript dans votre navigateur pour utiliser cet outil.',
  ],
  skip: [
    'Ir para o conteúdo',
    'Ir para o conteúdo',
    'Skip to content',
    'Ir al contenido',
    'Aller au contenu',
  ],
} satisfies Record<string, T5>;
export const SHELL_TEXTS: T5[] = Object.values(SHELL);

/** Textos → mapa simples no idioma da pessoa, para o JavaScript. */
export const texts = (m: Record<string, T5>, l: Locale): Record<string, string> =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, pick(v, l)]));

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

/** Documento inteiro de uma ferramenta. */
export function toolDocument(o: {
  locale: Locale;
  title: string;
  backHref: string;
  backLabel: string;
  body: string;
  guide?: Guide | undefined;
}): string {
  const t = (x: T5) => e(pick(x, o.locale));
  const g = o.guide;
  const guide = g
    ? `<dialog class="guide" data-guide aria-labelledby="guide-title">
<div class="guide-scroll" tabindex="0" role="group" aria-labelledby="guide-title">
  <h2 id="guide-title">${e(o.title)}</h2>
  <section><h3>${t(SHELL.guideWhat)}</h3><p>${t(g.what)}</p></section>
  <section><h3>${t(SHELL.guideWhy)}</h3><p>${t(g.why)}</p></section>
  <section><h3>${t(SHELL.guideSteps)}</h3><ol>${g.steps.map((x) => `<li><span>${t(x)}</span></li>`).join('')}</ol></section>
</div>
<form method="dialog"><button class="btn btn-lg wide" autofocus>${t(SHELL.guideGo)}</button></form>
<form method="dialog" class="guide-x"><button class="icon-btn" aria-label="${t(SHELL.close)}">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button></form>
</dialog>`
    : '';
  return `<!doctype html>
<html lang="${e(o.locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#07090c">
<title>${e(o.title)} · GamePro</title>
<link rel="preload" href="/assets/fonts/chakra-petch-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/bonus.css?v=${CSS_VERSION}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<script src="/assets/bonus.js?v=${JS_VERSION}" defer></script>
</head>
<body>
<a class="skip" href="#main">${t(SHELL.skip)}</a>
<header class="top">
  <a class="back" href="${e(o.backHref)}" aria-label="${t(SHELL.back)}: ${e(o.backLabel)}">${svg('<path d="M19 12H5M11 6l-6 6 6 6"/>')}<span>${t(SHELL.back)}</span></a>
  <h1>${e(o.title)}</h1>
  <div class="top-r">${g ? `<button class="icon-btn" type="button" data-guide-open aria-label="${t(SHELL.guideOpen)}" title="${t(SHELL.guideOpen)}">${svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2 1-1.2 1.8M12 16.8h.01"/>')}</button>` : ''}<button class="icon-btn" type="button" data-full hidden aria-label="${t(SHELL.full)}" title="${t(SHELL.full)}" data-on="${t(SHELL.exit)}" data-off="${t(SHELL.full)}">${svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button></div>
</header>
<noscript><p class="nojs">${t(SHELL.noJs)}</p></noscript>
${o.body}
${guide}
<div class="toast" data-toast role="status" aria-live="polite"></div>
</body>
</html>`;
}

/** Raiz da ferramenta: o JavaScript acha por `data-tool` e lê os textos em `data-t`. */
export const tool = (id: string, data: Record<string, unknown>, l: Locale, html: string): string =>
  `<main id="main" class="app app-${id}" data-tool="${id}" data-t="${e(JSON.stringify({ ...data, shell: texts({ copied: SHELL.copied }, l) }))}">${html}<p class="saved">${e(pick(SHELL.saved, l))}</p></main>`;

/** Escolha única em blocos grandes: rádios de verdade, com teclado. */
export const tiles = (
  name: string,
  legend: string,
  options: { value: string; label: string; hint?: string }[],
  selected: string,
  cls = '',
): string =>
  `<fieldset class="choice ${cls}"><legend>${e(legend)}</legend><div class="tiles">${options
    .map(
      (o) =>
        `<label class="tile"><input type="radio" name="${name}" value="${e(o.value)}"${o.value === selected ? ' checked' : ''}><span><strong>${e(o.label)}</strong>${o.hint ? `<small>${e(o.hint)}</small>` : ''}</span></label>`,
    )
    .join('')}</div></fieldset>`;

export const checks = (name: string, items: string[]): string =>
  `<ul class="checks">${items
    .map(
      (t, i) =>
        `<li><label><input type="checkbox" data-${name}="${i}"><i aria-hidden="true">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>')}</i><span>${e(t)}</span></label></li>`,
    )
    .join('')}</ul>`;

/** Abas: na lateral no computador, roláveis no topo do celular. */
export const tabs = (items: [string, string][]): string =>
  `<div class="tabs" role="tablist">${items
    .map(
      ([id, label], i) =>
        `<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${e(label)}</button>`,
    )
    .join('')}</div>`;
export const panel = (id: string, title: string, html: string, first = false): string =>
  `<section class="panel" role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}"${first ? '' : ' hidden'}><h2>${e(title)}</h2>${html}</section>`;

/** Tecla do jogo: toque no campo e aperte a tecla (ou o botão lateral do mouse). */
export const keyInput = (id: string, label: string): string =>
  `<label class="key"><input id="${id}" data-key maxlength="6" autocomplete="off" autocapitalize="off" spellcheck="false"><span>${e(label)}</span></label>`;

/** Anel de progresso; o JavaScript ajusta `--p` (0 a 100). */
export const ring = (inner: string, cls = ''): string =>
  `<div class="ring ${cls}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle class="ring-p" cx="60" cy="60" r="54" pathLength="100"/></svg><div class="ring-in">${inner}</div></div>`;
