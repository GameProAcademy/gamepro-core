import type { Locale } from '../identity/users.js';

/** ISO 3166-1 alfa-2 (mesma lista de bandeiras do CS2 PRO). Os nomes vêm do ICU do Node, no idioma da página. */
export const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW ' +
  'BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI ' +
  'FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN ' +
  'IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME ' +
  'MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF ' +
  'PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV ' +
  'SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE ' +
  'YT ZA ZM ZW'
).split(' ');
const CODES = new Set(COUNTRY_CODES);

export function isCountry(code: unknown): code is string {
  return typeof code === 'string' && CODES.has(code);
}

const names = new Map<Locale, Intl.DisplayNames>();
export function countryName(code: string, locale: Locale): string {
  let dn = names.get(locale);
  if (!dn) {
    dn = new Intl.DisplayNames([locale], { type: 'region' });
    names.set(locale, dn);
  }
  return dn.of(code) ?? code;
}

/** `<option>`s ordenadas pelo nome no idioma da página; `selected` pré-seleciona. Valores são códigos fixos. */
export function countryOptions(locale: Locale, selected?: string | null): string {
  const collator = new Intl.Collator(locale);
  return COUNTRY_CODES.map((c) => ({ c, n: countryName(c, locale) }))
    .sort((a, b) => collator.compare(a.n, b.n))
    .map(
      ({ c, n }) =>
        `<option value="${c}"${c === selected ? ' selected' : ''}>${n.replace(/[&<>"']/g, '')}</option>`,
    )
    .join('');
}
