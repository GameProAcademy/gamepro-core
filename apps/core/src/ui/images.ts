import { LOCALES } from '../identity/users.js';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRY_CODES } from '../i18n/countries.js';

/**
 * Imagens públicas da marca. Lista fechada (nada de caminho vindo da URL). Os arquivos ficam em
 * apps/core/assets/ e são lidos a partir de src/ (tsx) ou dist/ (bundle): ambos estão em apps/core/.
 */
type Entry = { file: string; crossOrigin: boolean; type: string };
const png = (file: string, crossOrigin = false): Entry => ({
  file,
  crossOrigin,
  type: 'image/png',
});
/** Telas do produto por idioma e fotos de alunos da página de planos (billing/subscribe-more.ts). */
const PRODUCT = Object.fromEntries(
  [
    ...['rounds', 'coach', 'academy'].flatMap((n) => LOCALES.map((l) => `${n}-${l}`)),
    ...['r4kill', 'shumi', 'fofes'].map((n) => `aluno-${n}`),
  ].map((n): [string, Entry] => {
    const file = `product/${n}.webp`;
    return [file, { file, crossOrigin: false, type: 'image/webp' }];
  }),
);
const IMAGES: Record<string, Entry> = {
  ...PRODUCT,
  // Logo oficial enviada pelo dono (15/12/2026); usada no cabeçalho do site.
  'brand/gamepro-logo.png': png('brand/gamepro-logo.png'),
  // Logo + "HUB ID" (3x) para os e-mails: carregada por clientes e webmails de outros domínios.
  'email/gamepro-hub-id-logo-v1.png': png('email/gamepro-hub-id-logo-v1.png', true),
  // Ícone do site (enviado pelo dono em 16/12/2026).
  'icon/favicon.ico': { file: 'icon/favicon.ico', crossOrigin: false, type: 'image/x-icon' },
  'icon/favicon-32.png': png('icon/favicon-32.png'),
  'icon/favicon-48.png': png('icon/favicon-48.png'),
  'icon/apple-touch-icon.png': png('icon/apple-touch-icon.png'),
  'icon/icon-192.png': png('icon/icon-192.png'),
  // App GamePro (o navegador lê os ícones também quando a instalação parte de outro site).
  'icon/app-192.png': png('icon/app-192.png', true),
  'icon/app-512.png': png('icon/app-512.png', true),
  'icon/app-maskable-512.png': png('icon/app-maskable-512.png', true),
  'icon/app-shot-wide.jpg': {
    file: 'icon/app-shot-wide.jpg',
    crossOrigin: true,
    type: 'image/jpeg',
  },
  'icon/app-shot-narrow.jpg': {
    file: 'icon/app-shot-narrow.jpg',
    crossOrigin: true,
    type: 'image/jpeg',
  },
  // Bandeiras (seletor de idioma e de país): as mesmas do CS2 PRO (flag-icons 7, MIT; ver
  // LICENSE-flag-icons.txt). Imagem SVG, e não emoji: o Windows não desenha bandeiras em emoji.
  ...Object.fromEntries(
    COUNTRY_CODES.map((code) => code.toLowerCase()).map((c) => [
      `flags/${c}.svg`,
      { file: `flags/${c}.svg`, crossOrigin: false, type: 'image/svg+xml' },
    ]),
  ),
};

const cache = new Map<string, Buffer>();

/** src/ui/images.ts (tsx) e dist/*.js (bundle) estão em profundidades diferentes; cwd pode ser a raiz. */
function assetsDir(): string {
  const candidates = [
    fileURLToPath(new URL('../../assets', import.meta.url)),
    fileURLToPath(new URL('../assets', import.meta.url)),
    resolve(process.cwd(), 'assets'),
    resolve(process.cwd(), 'apps/core/assets'),
  ];
  const found = candidates.find((c) => existsSync(resolve(c, 'brand/gamepro-logo.png')));
  if (!found) throw new Error('Diretório de assets do Core não encontrado');
  return found;
}

export async function loadImage(
  path: string,
): Promise<{ body: Buffer; crossOrigin: boolean; type: string } | undefined> {
  const entry = IMAGES[path];
  if (!entry) return undefined;
  let body = cache.get(path);
  if (!body) {
    body = await readFile(resolve(assetsDir(), entry.file));
    cache.set(path, body);
  }
  return { body, crossOrigin: entry.crossOrigin, type: entry.type };
}
