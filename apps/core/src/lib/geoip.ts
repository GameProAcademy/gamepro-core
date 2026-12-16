import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { isIP } from 'node:net';

/**
 * País de um IP, só para PRÉ-SELECIONAR o país no cadastro (o usuário sempre pode trocar; nada é gravado
 * sem a escolha dele). Base local `@ip-location-db/geo-whois-asn-country` (CC0, WHOIS + ASN), carregada
 * na primeira consulta: sem chamada externa e sem enviar o IP a terceiros.
 */
interface Table4 {
  start: Uint32Array;
  end: Uint32Array;
  cc: string[];
}
interface Table6 {
  start: BigUint64Array;
  end: BigUint64Array;
  cc: string[];
}
let v4: Table4 | null | undefined;
let v6: Table6 | null | undefined;

function dataDir(): string | null {
  try {
    const require = createRequire(import.meta.url);
    return dirname(require.resolve('@ip-location-db/geo-whois-asn-country/package.json'));
  } catch {
    return null;
  }
}

function load4(): Table4 | null {
  const dir = dataDir();
  if (!dir) return null;
  const lines = readFileSync(join(dir, 'geo-whois-asn-country-ipv4-num.csv'), 'utf8').split('\n');
  const start = new Uint32Array(lines.length);
  const end = new Uint32Array(lines.length);
  const cc: string[] = [];
  let n = 0;
  for (const line of lines) {
    const [a, b, c] = line.split(',');
    if (!a || !b || !c) continue;
    start[n] = Number(a);
    end[n] = Number(b);
    cc.push(c.trim());
    n++;
  }
  return { start: start.subarray(0, n), end: end.subarray(0, n), cc };
}

/** IPv6: compara só os 64 bits altos (alocações e rotas são de /64 ou mais largas). */
function load6(): Table6 | null {
  const dir = dataDir();
  if (!dir) return null;
  const lines = readFileSync(join(dir, 'geo-whois-asn-country-ipv6-num.csv'), 'utf8').split('\n');
  const start = new BigUint64Array(lines.length);
  const end = new BigUint64Array(lines.length);
  const cc: string[] = [];
  let n = 0;
  for (const line of lines) {
    const [a, b, c] = line.split(',');
    if (!a || !b || !c) continue;
    start[n] = BigInt(a) >> 64n;
    end[n] = BigInt(b) >> 64n;
    cc.push(c.trim());
    n++;
  }
  return { start: start.subarray(0, n), end: end.subarray(0, n), cc };
}

function search<T extends number | bigint>(
  starts: ArrayLike<T>,
  ends: ArrayLike<T>,
  value: T,
): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = starts[mid] as T;
    if (value < s) hi = mid - 1;
    else if (value > (ends[mid] as T)) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function ipv4ToNumber(ip: string): number {
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}

function ipv6High(ip: string): bigint {
  const [head = '', tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  return groups.slice(0, 4).reduce((acc, g) => (acc << 16n) + BigInt(parseInt(g || '0', 16)), 0n);
}

export function countryOfIp(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let ip = raw.trim();
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  const kind = isIP(ip);
  if (kind === 4) {
    if (v4 === undefined) v4 = load4();
    if (!v4) return undefined;
    const i = search(v4.start, v4.end, ipv4ToNumber(ip));
    return i >= 0 ? v4.cc[i] : undefined;
  }
  if (kind === 6) {
    if (v6 === undefined) v6 = load6();
    if (!v6) return undefined;
    const i = search(v6.start, v6.end, ipv6High(ip));
    return i >= 0 ? v6.cc[i] : undefined;
  }
  return undefined;
}
