/** Texto nos 5 idiomas, na ordem de `ORDER`: pt-BR, pt-PT, en, es, fr. */
import type { Locale } from '../identity/users.js';

export type T5 = readonly [string, string, string, string, string];
const ORDER: Record<Locale, number> = { 'pt-BR': 0, 'pt-PT': 1, en: 2, es: 3, fr: 4 };
export const pick = (t: T5, l: Locale): string => t[ORDER[l]] ?? t[0];
