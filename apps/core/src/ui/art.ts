/**
 * Arte vetorial ORIGINAL do GamePro Core, na linguagem de HUD de Counter-Strike (radar tático, mira,
 * bombsites, lados CT/T, insígnias de patente). Nenhum arquivo, mapa ou personagem da Valve é usado:
 * o mapa do radar é um layout fictício. Estilos via classes (CSP sem estilos inline).
 */

function ticks(): string {
  const out: string[] = [];
  for (let deg = 0; deg < 360; deg += 10) {
    const rad = (deg * Math.PI) / 180;
    const r1 = deg % 30 === 0 ? 272 : 280;
    const x1 = 300 + r1 * Math.cos(rad);
    const y1 = 300 + r1 * Math.sin(rad);
    const x2 = 300 + 290 * Math.cos(rad);
    const y2 = 300 + 290 * Math.sin(rad);
    out.push(
      `<line class="art-tick" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`,
    );
  }
  return out.join('');
}

function grid(): string {
  const lines: string[] = [];
  for (let v = 0; v <= 600; v += 50) {
    lines.push(`<line class="art-grid" x1="${v}" y1="0" x2="${v}" y2="600"/>`);
    lines.push(`<line class="art-grid" x1="0" y1="${v}" x2="600" y2="${v}"/>`);
  }
  return lines.join('');
}

function site(x: number, y: number, letter: 'A' | 'B'): string {
  const r = 30;
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  return `<g><polygon class="art-site" points="${pts}"/><text class="art-site-text" x="${x}" y="${y + 11}" text-anchor="middle">${letter}</text></g>`;
}

/** Radar tático com mapa fictício, bombsites A/B, posições CT/T e mira central. */
export function heroRadar(): string {
  return `<svg class="hero-art" viewBox="0 0 600 600" aria-hidden="true" focusable="false">
<defs>
  <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#a4ee65" stop-opacity="0"/>
    <stop offset="1" stop-color="#a4ee65" stop-opacity=".28"/>
  </linearGradient>
  <clipPath id="radarClip"><circle cx="300" cy="300" r="290"/></clipPath>
</defs>
<g clip-path="url(#radarClip)">
  ${grid()}
  <polygon class="art-wall" points="120,110 260,110 260,170 210,170 210,230 120,230"/>
  <polygon class="art-wall" points="330,90 480,90 480,250 420,250 420,150 330,150"/>
  <polygon class="art-wall" points="250,250 350,250 350,330 300,330 300,370 250,370"/>
  <polygon class="art-wall" points="90,300 190,300 190,470 120,470 120,360 90,360"/>
  <polygon class="art-wall" points="380,330 500,330 500,420 450,420 450,500 380,500"/>
  <polygon class="art-wall" points="230,430 330,430 330,520 230,520"/>
  <polyline class="art-lane route draw" points="300,560 300,420 220,400 170,410"/>
  <polyline class="art-lane route draw" points="300,560 360,470 360,300 420,180"/>
  <polyline class="art-lane route draw" points="300,40 300,200 420,180"/>
  <path class="radar-sweep art-sweep" d="M300 300 L590 300 A290 290 0 0 0 522 112 Z"/>
</g>
<circle class="art-ring" cx="300" cy="300" r="290"/>
<circle class="art-ring-soft" cx="300" cy="300" r="220"/>
<circle class="art-ring-soft" cx="300" cy="300" r="150"/>
<circle class="art-ring-soft" cx="300" cy="300" r="80"/>
${ticks()}
${site(420, 180, 'A')}
${site(170, 410, 'B')}
<circle class="art-ct blip" cx="290" cy="520" r="7"/>
<circle class="art-ct blip blip-2" cx="330" cy="505" r="7"/>
<circle class="art-ct blip blip-3" cx="260" cy="480" r="7"/>
<circle class="art-t blip blip-2" cx="300" cy="70" r="7"/>
<circle class="art-t blip" cx="340" cy="95" r="7"/>
<circle class="art-t blip blip-3" cx="265" cy="110" r="7"/>
<g>
  <line class="art-cross" x1="300" y1="262" x2="300" y2="288"/>
  <line class="art-cross" x1="300" y1="312" x2="300" y2="338"/>
  <line class="art-cross" x1="262" y1="300" x2="288" y2="300"/>
  <line class="art-cross" x1="312" y1="300" x2="338" y2="300"/>
  <circle class="art-cross-dot" cx="300" cy="300" r="3"/>
</g>
</svg>`;
}

/** Marca GamePro ID: retículo de mira dentro de um anel. */
export function brandMark(): string {
  return `<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
<rect class="mark-bg" x="0" y="0" width="40" height="40" rx="9"/>
<circle class="mark-ring" cx="20" cy="20" r="11"/>
<line class="mark-cross" x1="20" y1="4" x2="20" y2="12"/><line class="mark-cross" x1="20" y1="28" x2="20" y2="36"/>
<line class="mark-cross" x1="4" y1="20" x2="12" y2="20"/><line class="mark-cross" x1="28" y1="20" x2="36" y2="20"/>
<circle class="mark-dot" cx="20" cy="20" r="2.5"/>
</svg>`;
}

export type Icon =
  | 'shield'
  | 'link'
  | 'bolt'
  | 'alert'
  | 'check'
  | 'info'
  | 'arrow'
  | 'lock'
  | 'rank'
  | 'users'
  | 'userPlus'
  | 'ban'
  | 'power'
  | 'mail'
  | 'key'
  | 'globe'
  | 'clock'
  | 'search'
  | 'note'
  | 'crown'
  | 'grid'
  | 'download'
  | 'id'
  | 'card'
  | 'copy'
  | 'book'
  | 'gift'
  | 'target'
  | 'tag'
  | 'receipt'
  | 'chart'
  | 'sliders'
  | 'server'
  | 'refresh'
  | 'layers'
  | 'chevron'
  | 'eye'
  | 'eyeOff';

const ICON_PATHS: Record<Icon, string> = {
  book: '<path d="M12 6c-2-1.6-5-2-9-2v14c4 0 7 .4 9 2 2-1.6 5-2 9-2V4c-4 0-7 .4-9 2zM12 6v14"/>',
  gift: '<path d="M4 12h16v9H4zM3 8h18v4H3zM12 8v13"/><path d="M12 8S10.5 3 7.8 3.4 7 8 12 8zM12 8s1.5-5 4.2-4.6S17 8 12 8z"/>',
  shield:
    '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  rank: '<path d="M5 9l7-5 7 5M5 14l7-5 7 5M5 19l7-5 7 5"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.8c1.9.8 3.1 2.6 3.5 5.2"/>',
  userPlus:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5"/><path d="M19 8v6M16 11h6"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1011.4 0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6 8.5-6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M12 3a14 14 0 000 18 14 14 0 000-18"/><path d="M3 12h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4M8 12h8M8 16h6"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 16.5c.6-1.6 1.9-2.5 3.5-2.5s2.9.9 3.5 2.5M15 10h3M15 13h3"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
  target:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
  tag: '<path d="M3 12V4a1 1 0 011-1h8l9 9-9 9-9-9z"/><circle cx="8" cy="8" r="1.5"/>',
  receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  sliders:
    '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  server:
    '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  refresh:
    '<path d="M20 11a8 8 0 00-14.3-4.9L3 9"/><path d="M3 4v5h5M4 13a8 8 0 0014.3 4.9L21 15"/><path d="M21 20v-5h-5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M10.6 5.1A10.6 10.6 0 0112 5c6.4 0 10 7 10 7a17.6 17.6 0 01-2.7 3.6M6.6 6.6A17.4 17.4 0 002 12s3.6 7 10 7a9.8 9.8 0 005.4-1.6"/><path d="M9.9 9.9a3 3 0 004.2 4.2M3 3l18 18"/>',
};

/**
 * Marca da FACEIT, só para identificar o provedor no próprio botão ("Entrar com FACEIT"). Desenho de
 * Simple Icons (CC0), o mesmo usado no CS2 INSIGHTS; cor segue o texto do botão; forma nunca alterada.
 */
export function faceitMark(cls = 'brand-mark'): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" data-brand="faceit"><path d="M23.999 2.705a.167.167 0 00-.312-.1 1141.27 1141.27 0 00-6.053 9.375H.218c-.221 0-.301.282-.11.352 7.227 2.73 17.667 6.836 23.5 9.134.15.06.39-.08.39-.18z"/></svg>`;
}

export function icon(name: Icon, cls = ''): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name]}</svg>`;
}

/** Ícone de estado grande (sucesso/erro/info) com anéis de HUD. */
export function stateIcon(kind: 'success' | 'error' | 'info'): string {
  const inner =
    kind === 'success'
      ? '<path d="M22 33l7 7 13-15"/>'
      : kind === 'error'
        ? '<path d="M32 20v15M32 42h.01"/>'
        : '<path d="M32 29v14M32 21h.01"/>';
  return `<svg class="state-icon state-${kind}" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="28" stroke-opacity=".35"/><circle cx="32" cy="32" r="20"/>${inner}</svg>`;
}

/** Avatar hexagonal (estilo insígnia) com as iniciais; o anel neon gira lentamente. */
let clipSeq = 0;

/**
 * Avatar hexagonal. Com `photo` (URL da foto global, mesmo domínio), a foto é recortada no hexágono interno;
 * sem foto, mostra as iniciais.
 */
export function hexAvatar(name: string, size: 'lg' | 'sm' = 'lg', photo?: string | null): string {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] ?? '')
      .join('')
      .toUpperCase()
      .replace(/[^\p{L}\p{N}]/gu, '') || 'GP';
  const core = '50,12 83,31 83,69 50,88 17,69 17,31';
  if (photo && /^\/avatars\/[A-Za-z0-9]{6}\.webp\?v=[0-9a-f]{16}$/.test(photo)) {
    const id = `hexclip${++clipSeq}`;
    return `<span class="hex-avatar hex-${size} has-photo" aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false"><defs><clipPath id="${id}"><polygon points="${core}"/></clipPath></defs><polygon class="hex-ring" points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5"/><image href="${photo}" x="12" y="12" width="76" height="76" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/></svg></span>`;
  }
  return `<span class="hex-avatar hex-${size}" aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false"><polygon class="hex-ring" points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5"/><polygon class="hex-core" points="${core}"/></svg><b>${initials
    .slice(0, 2)
    .replace(/[&<>"']/g, '')}</b></span>`;
}
