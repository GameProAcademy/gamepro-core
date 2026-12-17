import type { FastifyRequest } from 'fastify';
import type { Locale } from '../identity/users.js';
import { readLocaleCookie, setLocale } from '../lib/request-context.js';
import { resolveLocale } from './messages.js';

/**
 * Idioma da página: `?lang=` explícito, depois a escolha do seletor (cookie), depois o idioma do perfil e por
 * fim o navegador. O seletor vale para todas as páginas, inclusive as da equipe. Fica registrado na requisição
 * para os textos do Admin.
 */
export function pageLocale(req: FastifyRequest, profileLocale?: string | null): Locale {
  const q = (req.query as { lang?: unknown } | undefined)?.lang;
  const locale = resolveLocale(
    typeof q === 'string' ? q : undefined,
    readLocaleCookie(req.headers.cookie),
    profileLocale ?? undefined,
    req.headers['accept-language'],
  );
  setLocale(locale);
  return locale;
}
