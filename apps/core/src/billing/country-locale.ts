import type { Locale } from '../identity/users.js';

/**
 * Idioma pelo país do endereço de cobrança, exatamente como a receita "Assinatura Aprovada" do Automator
 * (WordPress) escolhia o e-mail de boas-vindas e o `preferred_language`:
 * BR → pt-BR; PT → pt-PT; FR → fr; ES/MX/AR/CL/UY → es; US/UK/GB/AU/NZ → en; qualquer outro → en.
 * Extensão pedida pelo dono (16/12/2026): todos os países de língua espanhola recebem es.
 * Sem país conhecido devolve `undefined` (o chamador usa o idioma escolhido no checkout).
 */
const BY_COUNTRY: Record<string, Locale> = {
  BR: 'pt-BR',
  PT: 'pt-PT',
  FR: 'fr',
  ES: 'es',
  MX: 'es',
  AR: 'es',
  CL: 'es',
  UY: 'es',
  // Demais países de língua espanhola (decisão do dono, 16/12/2026).
  BO: 'es',
  CO: 'es',
  CR: 'es',
  CU: 'es',
  DO: 'es',
  EC: 'es',
  GQ: 'es',
  GT: 'es',
  HN: 'es',
  NI: 'es',
  PA: 'es',
  PE: 'es',
  PR: 'es',
  PY: 'es',
  SV: 'es',
  VE: 'es',
  US: 'en',
  UK: 'en',
  GB: 'en',
  AU: 'en',
  NZ: 'en',
};

export function normalizeCountry(value: string | null | undefined): string | undefined {
  const c = value?.trim().toUpperCase();
  return c && /^[A-Z]{2}$/.test(c) ? c : undefined;
}

export function localeForCountry(country: string | null | undefined): Locale | undefined {
  const c = normalizeCountry(country);
  if (!c) return undefined;
  return BY_COUNTRY[c] ?? 'en';
}
