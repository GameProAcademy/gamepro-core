import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Imagens públicas da marca. Lista fechada (nada de caminho vindo da URL). Os arquivos ficam em
 * apps/core/assets/ e são lidos a partir de src/ (tsx) ou dist/ (bundle): ambos estão em apps/core/.
 */
const IMAGES: Record<string, { file: string; crossOrigin: boolean }> = {
  // Logo oficial enviada pelo dono (15/12/2026); usada no cabeçalho do site.
  'brand/gamepro-logo.png': { file: 'brand/gamepro-logo.png', crossOrigin: false },
  // Logo + "HUB ID" (3x) para os e-mails: carregada por clientes e webmails de outros domínios.
  'email/gamepro-hub-id-logo-v1.png': {
    file: 'email/gamepro-hub-id-logo-v1.png',
    crossOrigin: true,
  },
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
): Promise<{ body: Buffer; crossOrigin: boolean } | undefined> {
  const entry = IMAGES[path];
  if (!entry) return undefined;
  let body = cache.get(path);
  if (!body) {
    body = await readFile(resolve(assetsDir(), entry.file));
    cache.set(path, body);
  }
  return { body, crossOrigin: entry.crossOrigin };
}
