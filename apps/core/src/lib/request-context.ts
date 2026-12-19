import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage } from 'node:http';
import { LOCALES, type Locale } from '../identity/users.js';

/** Cookie do idioma escolhido no seletor (mesmo papel do `cs2pro_locale` no CS2 PRO). */
export const LOCALE_COOKIE = 'gamepro_locale';

interface RequestInfo {
  method: string;
  /** Caminho + query da requisição atual (para o seletor de idioma voltar à mesma página). */
  url: string;
  /** Quem está logado nas páginas da conta (cartão do jogador e atalhos de admin na barra lateral). */
  viewer?: Viewer;
  /** Idioma da página desta requisição (textos do Admin usam isto). */
  locale?: Locale;
}

export interface Viewer {
  displayName: string;
  publicId: string;
  country: string | null;
  emailVerified: boolean;
  mfa: boolean;
  /** Foto global (caminho relativo e versionado) ou null. */
  photo?: string | null;
  /** Chaves dos itens de administração que os papéis permitem (barra lateral). */
  nav: string[];
}

export function setViewer(viewer: Viewer): void {
  const info = storage.getStore();
  if (info) info.viewer = viewer;
}

export function currentViewer(): Viewer | undefined {
  return storage.getStore()?.viewer;
}

const storage = new AsyncLocalStorage<RequestInfo>();

export function setLocale(locale: Locale): void {
  const info = storage.getStore();
  if (info) info.locale = locale;
}

/** Idioma desta requisição (pt-BR fora de requisição ou antes de ser definido). */
export function currentLocale(): Locale {
  return storage.getStore()?.locale ?? 'pt-BR';
}

export function runWithRequest<T>(req: IncomingMessage, fn: () => T): T {
  return storage.run({ method: req.method ?? 'GET', url: req.url ?? '/' }, fn);
}

/**
 * Para onde o seletor de idioma volta: a página atual sem `lang` (o cookie passa a mandar). Só GET; uma
 * página de resultado de POST volta ao início.
 */
export function currentReturnPath(): string {
  const info = storage.getStore();
  if (!info || info.method !== 'GET') return '/';
  const url = new URL(info.url, 'http://local');
  url.searchParams.delete('lang');
  const qs = url.searchParams.toString();
  return `${url.pathname}${qs ? `?${qs}` : ''}`;
}

export function readLocaleCookie(header: string | undefined): Locale | undefined {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== LOCALE_COOKIE) continue;
    const value = decodeURIComponent(v.join('='));
    return LOCALES.find((l) => l === value);
  }
  return undefined;
}

/** Caminho interno seguro para redirecionar (nunca outro host). */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.includes('\\') || /[\r\n]/.test(value) || value.length > 2048) return '/';
  return value;
}
