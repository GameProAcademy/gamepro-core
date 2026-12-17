import type { IncomingMessage } from 'node:http';
import type { Locale } from '../identity/users.js';
import { countryOfIp } from '../lib/geoip.js';

/**
 * Idioma sugerido pelo país do visitante (decisão do dono: o site abre no idioma da geolocalização; sem
 * localização, vale o idioma do navegador; sem nenhum dos dois, inglês). Países com mais de um idioma
 * oficial entre os nossos (Bélgica, Suíça, Canadá, Luxemburgo...) ficam de fora: decide o navegador.
 */
const BY_COUNTRY: Record<string, Locale> = {
  BR: 'pt-BR',
  ...Object.fromEntries(['PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL'].map((c) => [c, 'pt-PT'])),
  ...Object.fromEntries(
    [
      'ES',
      'MX',
      'AR',
      'CO',
      'CL',
      'PE',
      'VE',
      'EC',
      'GT',
      'CU',
      'BO',
      'DO',
      'HN',
      'PY',
      'SV',
      'NI',
      'CR',
      'PA',
      'UY',
      'PR',
      'GQ',
    ].map((c) => [c, 'es']),
  ),
  ...Object.fromEntries(
    [
      'FR',
      'MC',
      'SN',
      'CI',
      'ML',
      'BF',
      'NE',
      'TG',
      'BJ',
      'GN',
      'CM',
      'GA',
      'CG',
      'CD',
      'CF',
      'TD',
      'MG',
      'DJ',
      'KM',
      'HT',
      'BI',
      'RE',
      'GP',
      'MQ',
      'GF',
      'YT',
      'PM',
      'NC',
      'PF',
      'WF',
      'BL',
      'MF',
    ].map((c) => [c, 'fr']),
  ),
  ...Object.fromEntries(
    ['US', 'GB', 'IE', 'AU', 'NZ', 'JM', 'TT', 'BS', 'BB'].map((c) => [c, 'en']),
  ),
} as Record<string, Locale>;

export function localeForCountry(code: string | undefined): Locale | undefined {
  return code ? BY_COUNTRY[code.toUpperCase()] : undefined;
}

/** País do visitante: cabeçalho da Cloudflare (se o tráfego passar por ela) ou a base local de IP. */
export function visitorCountry(req: IncomingMessage): string | undefined {
  const cf = req.headers['cf-ipcountry'];
  if (typeof cf === 'string' && /^[A-Za-z]{2}$/.test(cf)) return cf.toUpperCase();
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return countryOfIp(first || req.socket.remoteAddress || '') ?? undefined;
}
