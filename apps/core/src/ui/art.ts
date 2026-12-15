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

type Icon = 'shield' | 'link' | 'bolt' | 'alert' | 'check' | 'info' | 'arrow' | 'lock' | 'rank';

const ICON_PATHS: Record<Icon, string> = {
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
};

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
