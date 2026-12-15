import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Fontes auto-hospedadas (SIL OFL 1.1, via @fontsource). Lista fechada: nada de caminho vindo da URL. */
export const FONT_FILES: Record<string, string> = {
  'chakra-petch-600-latin.woff2':
    '@fontsource/chakra-petch/files/chakra-petch-latin-600-normal.woff2',
  'chakra-petch-600-latin-ext.woff2':
    '@fontsource/chakra-petch/files/chakra-petch-latin-ext-600-normal.woff2',
  'chakra-petch-700-latin.woff2':
    '@fontsource/chakra-petch/files/chakra-petch-latin-700-normal.woff2',
  'chakra-petch-700-latin-ext.woff2':
    '@fontsource/chakra-petch/files/chakra-petch-latin-ext-700-normal.woff2',
  'ibm-plex-sans-400-latin.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-400-latin-ext.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-400-normal.woff2',
  'ibm-plex-sans-500-latin.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2',
  'ibm-plex-sans-500-latin-ext.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-500-normal.woff2',
  'ibm-plex-sans-600-latin.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-sans-600-latin-ext.woff2':
    '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-600-normal.woff2',
};

const cache = new Map<string, Buffer>();

export async function loadFont(name: string): Promise<Buffer | undefined> {
  const spec = FONT_FILES[name];
  if (!spec) return undefined;
  const hit = cache.get(name);
  if (hit) return hit;
  const data = await readFile(require.resolve(spec));
  cache.set(name, data);
  return data;
}

const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF';

function face(family: string, file: string, weight: number): string {
  return [
    `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(/assets/fonts/${file}-${weight}-latin.woff2) format('woff2');unicode-range:${LATIN}}`,
    `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(/assets/fonts/${file}-${weight}-latin-ext.woff2) format('woff2');unicode-range:${LATIN_EXT}}`,
  ].join('\n');
}

export const FONT_FACES = [
  face('Chakra Petch', 'chakra-petch', 600),
  face('Chakra Petch', 'chakra-petch', 700),
  face('IBM Plex Sans', 'ibm-plex-sans', 400),
  face('IBM Plex Sans', 'ibm-plex-sans', 500),
  face('IBM Plex Sans', 'ibm-plex-sans', 600),
].join('\n');
