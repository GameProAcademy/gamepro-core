/** Peças comuns das ferramentas dos bônus. Todo o texto sai do servidor; o JavaScript só lê `data-t`. */
import { createHash } from 'node:crypto';
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { BONUS_JS } from './client.js';

const VERSION = createHash('sha256').update(BONUS_JS).digest('hex').slice(0, 12);

/** Textos → mapa simples no idioma da pessoa, para o JavaScript. */
export const texts = (m: Record<string, T5>, l: Locale): Record<string, string> =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, pick(v, l)]));

const SAVED: T5 = [
  'O que você preenche fica salvo só neste navegador.',
  'O que preenche fica guardado só neste navegador.',
  'What you fill in is saved only in this browser.',
  'Lo que completas se guarda solo en este navegador.',
  'Vos données sont enregistrées uniquement dans ce navigateur.',
];
const NO_JS: T5 = [
  'Ative o JavaScript do navegador para usar esta ferramenta.',
  'Ative o JavaScript do navegador para usar esta ferramenta.',
  'Turn on JavaScript in your browser to use this tool.',
  'Activa JavaScript en tu navegador para usar esta herramienta.',
  'Activez JavaScript dans votre navigateur pour utiliser cet outil.',
];

export const tool = (id: string, data: unknown, l: Locale, html: string): string =>
  `<noscript><p class="alert alert-info">${e(pick(NO_JS, l))}</p></noscript>
<div class="bt" data-tool="${id}" data-t="${e(JSON.stringify(data))}">${html}<p class="hint">${e(pick(SAVED, l))}</p></div>
<script src="/assets/bonus.js?v=${VERSION}" defer></script>`;

export const card = (title: string, html: string, attrs = ''): string =>
  `<section class="card-block bt-card"${attrs}><h2>${e(title)}</h2>${html}</section>`;

export const field = (id: string, label: string, control: string): string =>
  `<div class="field"><label for="${id}">${e(label)}</label>${control}</div>`;

export const select = (id: string, options: [string, string][], selected?: string): string =>
  `<select id="${id}">${options
    .map(([v, t]) => `<option value="${e(v)}"${v === selected ? ' selected' : ''}>${e(t)}</option>`)
    .join('')}</select>`;

export const checks = (name: string, items: string[]): string =>
  `<ul class="bt-checks">${items
    .map(
      (t, i) =>
        `<li><label><input type="checkbox" data-${name}="${i}"><span>${e(t)}</span></label></li>`,
    )
    .join('')}</ul>`;
