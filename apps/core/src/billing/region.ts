/**
 * Mercado regional do preço (missão Global Billing & Identity, lacuna G5).
 * Cada preço do plano tem um mercado explícito (`gamepro_plan_prices.market`). O servidor escolhe o mercado
 * pelo país, nesta ordem: país de cobrança já conhecido (perfil do GamePro ID ou cliente Stripe) → país
 * estimado pelo IP → EUA. O país estimado nunca vira país de cobrança confirmado; a Stripe confirma o
 * endereço no Checkout. Nada de câmbio próprio: só preços que existem na Stripe.
 */
export type Market = 'BR' | 'EU' | 'GB' | 'US' | 'LATAM' | 'MX' | 'AU';
export const MARKETS: readonly Market[] = ['BR', 'EU', 'GB', 'US', 'LATAM', 'MX', 'AU'];

/** Rótulo do preço na Stripe → mercado (os rótulos atuais do Passe). */
const BY_NICKNAME: Record<string, Market> = {
  'Real / Brasil': 'BR',
  'Euro / Europa': 'EU',
  'Libras / Reino Unido': 'GB',
  'Dólar / Estados Unidos': 'US',
  'Dólar / LATAM': 'LATAM',
  'Peso / México': 'MX',
  'Dólar / Austrália': 'AU',
};

export function marketFromNickname(nickname: string | null | undefined): Market | null {
  return (nickname && BY_NICKNAME[nickname.trim()]) || null;
}

// Zona do euro + demais países da UE/EEE e microestados europeus que usam o euro.
const EU = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'IS',
  'LI',
  'NO',
  'CH',
  'AD',
  'MC',
  'SM',
  'VA',
  'ME',
  'XK',
]);
// América Latina e Caribe hispânico (exceto Brasil e México, que têm mercado próprio).
const LATAM = new Set([
  'AR',
  'BO',
  'CL',
  'CO',
  'CR',
  'CU',
  'DO',
  'EC',
  'SV',
  'GT',
  'HN',
  'NI',
  'PA',
  'PY',
  'PE',
  'PR',
  'UY',
  'VE',
  'BZ',
  'GY',
  'SR',
  'HT',
  'JM',
  'TT',
  'BS',
  'BB',
]);

/** País (ISO 3166-1 alfa-2) → mercado. Sem país ou país sem mercado próprio → EUA (USD). */
export function marketForCountry(country: string | null | undefined): Market {
  const c = country?.trim().toUpperCase();
  if (!c || !/^[A-Z]{2}$/.test(c)) return 'US';
  if (c === 'BR') return 'BR';
  if (c === 'MX') return 'MX';
  if (c === 'GB' || c === 'UK') return 'GB';
  if (c === 'AU' || c === 'NZ') return 'AU';
  if (EU.has(c)) return 'EU';
  if (LATAM.has(c)) return 'LATAM';
  return 'US';
}

export type CountrySource = 'billing' | 'profile' | 'ip' | 'fallback';

/** Escolhe o país de referência e diz de onde veio (fica na metadata do Checkout). */
export function referenceCountry(input: {
  billingCountry?: string | null;
  profileCountry?: string | null;
  ipCountry?: string | null;
}): { country: string | null; source: CountrySource } {
  const ok = (v: string | null | undefined) =>
    v && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null;
  const billing = ok(input.billingCountry);
  if (billing) return { country: billing, source: 'billing' };
  const profile = ok(input.profileCountry);
  if (profile) return { country: profile, source: 'profile' };
  const ip = ok(input.ipCountry);
  if (ip && ip !== 'XX' && ip !== 'T1') return { country: ip, source: 'ip' };
  return { country: null, source: 'fallback' };
}
