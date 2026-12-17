import type { Locale } from '../identity/users.js';
import { currentLocale } from '../lib/request-context.js';
import { ADMIN_TRANSLATIONS } from './admin-translations.js';

/**
 * Textos das páginas da equipe (Admin). A frase em pt-BR é a chave; as traduções ficam em
 * `admin-translations.ts` (en, es, fr; pt-PT só quando difere). O idioma vem da requisição (seletor do topo).
 * Um teste garante que toda frase usada na função `a` tem tradução nos outros idiomas e que nenhuma tradução
 * tem caracteres de HTML, então o resultado pode ir direto para o HTML. Variáveis com dados de usuário
 * devem chegar já escapadas quando o texto for para HTML.
 */
export function a(pt: string, vars: Record<string, string | number> = {}): string {
  return translate(currentLocale(), pt, vars);
}

export function translate(
  locale: Locale,
  pt: string,
  vars: Record<string, string | number> = {},
): string {
  const entry = ADMIN_TRANSLATIONS[pt];
  const text =
    locale === 'pt-BR'
      ? pt
      : locale === 'pt-PT'
        ? (entry?.['pt-PT'] ?? pt)
        : (entry?.[locale] ?? pt);
  return text.replace(/\{(\w+)\}/g, (_, k: string) =>
    vars[k] === undefined ? `{${k}}` : String(vars[k]),
  );
}

/** Formato de data e hora no idioma da página (horário de Brasília, referência da equipe). */
export function adminDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat(currentLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));
}
