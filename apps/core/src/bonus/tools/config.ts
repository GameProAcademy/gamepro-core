/** Kit de configuração: vídeo por tipo de PC, sensibilidade, arquivos .cfg e antes/depois do FPS. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { card, checks, field, select, texts, tool } from './shared.js';

const UI = {
  video: [
    '1. Ajustes de vídeo',
    '1. Definições de vídeo',
    '1. Video settings',
    '1. Ajustes de video',
    '1. Réglages vidéo',
  ],
  pc: ['O seu PC', 'O seu PC', 'Your PC', 'Tu PC', 'Votre PC'],
  low: [
    'Fraco: placa integrada ou de entrada',
    'Fraco: placa integrada ou de entrada',
    'Low-end: integrated or entry-level graphics',
    'Básico: gráfica integrada o de entrada',
    'Modeste : carte graphique intégrée ou d’entrée de gamme',
  ],
  mid: [
    'Médio: roda bem, mas cai em smokes',
    'Médio: corre bem, mas baixa nas smokes',
    'Mid-range: fine, but drops in smokes',
    'Medio: va bien, pero baja con las smokes',
    'Moyen : fluide, mais chute dans les smokes',
  ],
  high: [
    'Forte: sobra FPS para o monitor',
    'Forte: FPS de sobra para o monitor',
    'High-end: more FPS than the monitor needs',
    'Potente: le sobran FPS para el monitor',
    'Puissant : plus de FPS que l’écran n’en affiche',
  ],
  menu: [
    'No jogo: Configurações › Vídeo. Os nomes estão em inglês, como no jogo em inglês.',
    'No jogo: Definições › Vídeo. Os nomes estão em inglês, como no jogo em inglês.',
    'In the game: Settings › Video.',
    'En el juego: Configuración › Video. Los nombres están en inglés, como en el juego en inglés.',
    'Dans le jeu : Paramètres › Vidéo. Les noms sont en anglais, comme dans la version anglaise.',
  ],
  setting: ['Ajuste', 'Definição', 'Setting', 'Ajuste', 'Réglage'],
  value: ['Valor', 'Valor', 'Value', 'Valor', 'Valeur'],
  native: [
    'Nativa do monitor',
    'Nativa do monitor',
    'Your monitor’s native',
    'Nativa del monitor',
    'Native de l’écran',
  ],
  shadowNote: [
    'Sombras baixas dão mais FPS, mas escondem a sombra de quem está chegando. Se o FPS permitir, suba esse ajuste primeiro.',
    'Sombras baixas dão mais FPS, mas escondem a sombra de quem está a chegar. Se o FPS permitir, suba esta definição primeiro.',
    'Low shadows give more FPS but hide the shadow of someone coming. If your FPS allows it, raise this one first.',
    'Las sombras bajas dan más FPS, pero ocultan la sombra de quien se acerca. Si los FPS lo permiten, sube este ajuste primero.',
    'Des ombres basses donnent plus de FPS, mais cachent l’ombre de celui qui arrive. Si possible, augmentez ce réglage en premier.',
  ],
  sens: [
    '2. Sensibilidade',
    '2. Sensibilidade',
    '2. Sensitivity',
    '2. Sensibilidad',
    '2. Sensibilité',
  ],
  dpi: ['DPI do mouse', 'DPI do rato', 'Mouse DPI', 'DPI del ratón', 'DPI de la souris'],
  ingame: [
    'Sensibilidade no jogo',
    'Sensibilidade no jogo',
    'In-game sensitivity',
    'Sensibilidad en el juego',
    'Sensibilité en jeu',
  ],
  turn: [
    'para girar 360°',
    'para rodar 360°',
    'for a full 360°',
    'para girar 360°',
    'pour un tour complet',
  ],
  sensNote: [
    'O eDPI serve para comparar com outros jogadores. Mudou o DPI? Ajuste a sensibilidade até chegar ao mesmo eDPI.',
    'O eDPI serve para comparar com outros jogadores. Mudou o DPI? Ajuste a sensibilidade até chegar ao mesmo eDPI.',
    'eDPI lets you compare with other players. Changed your DPI? Adjust sensitivity until the eDPI matches.',
    'El eDPI sirve para compararte con otros jugadores. ¿Cambiaste el DPI? Ajusta la sensibilidad hasta llegar al mismo eDPI.',
    'L’eDPI permet de se comparer aux autres joueurs. Nouveau DPI ? Ajustez la sensibilité pour retrouver le même eDPI.',
  ],
  files: [
    '3. Arquivos prontos',
    '3. Ficheiros prontos',
    '3. Ready-made files',
    '3. Archivos listos',
    '3. Fichiers prêts',
  ],
  cap: [
    'Limite de FPS (0 = sem limite)',
    'Limite de FPS (0 = sem limite)',
    'FPS limit (0 = no limit)',
    'Límite de FPS (0 = sin límite)',
    'Limite de FPS (0 = sans limite)',
  ],
  keys: [
    'Teclas das granadas (opcional). Deixe vazio para manter as suas. Use uma letra, um número, mouse4 ou mouse5; a tecla escolhida perde a função anterior.',
    'Teclas das granadas (opcional). Deixe vazio para manter as suas. Use uma letra, um número, mouse4 ou mouse5; a tecla escolhida perde a função anterior.',
    'Grenade keys (optional). Leave empty to keep yours. Use a letter, a number, mouse4 or mouse5; the key loses its previous function.',
    'Teclas de granadas (opcional). Déjalo vacío para mantener las tuyas. Usa una letra, un número, mouse4 o mouse5; la tecla pierde su función anterior.',
    'Touches des grenades (facultatif). Laissez vide pour garder les vôtres. Lettre, chiffre, mouse4 ou mouse5 ; la touche perd son ancienne fonction.',
  ],
  badKey: [
    'Tecla não reconhecida: {k}. Ela ficou fora do arquivo.',
    'Tecla não reconhecida: {k}. Ficou fora do ficheiro.',
    'Key not recognized: {k}. It was left out of the file.',
    'Tecla no reconocida: {k}. Quedó fuera del archivo.',
    'Touche non reconnue : {k}. Elle n’est pas dans le fichier.',
  ],
  personal: [
    'Seus ajustes: sensibilidade, limite de FPS e teclas',
    'Os seus ajustes: sensibilidade, limite de FPS e teclas',
    'Your settings: sensitivity, FPS limit and keys',
    'Tus ajustes: sensibilidad, límite de FPS y teclas',
    'Vos réglages : sensibilité, limite de FPS et touches',
  ],
  practice: [
    'Servidor de treino: granadas infinitas, trajetória e sem bots',
    'Servidor de treino: granadas infinitas, trajetória e sem bots',
    'Practice server: infinite grenades, trajectory and no bots',
    'Servidor de práctica: granadas infinitas, trayectoria y sin bots',
    'Serveur d’entraînement : grenades infinies, trajectoire et sans bots',
  ],
  download: ['Baixar', 'Descarregar', 'Download', 'Descargar', 'Télécharger'],
  how: ['Como instalar', 'Como instalar', 'How to install', 'Cómo instalar', 'Comment installer'],
  check: [
    '4. Se o jogo ainda trava',
    '4. Se o jogo ainda engasga',
    '4. If it still stutters',
    '4. Si aún hay tirones',
    '4. Si ça saccade encore',
  ],
  compare: [
    '5. Antes e depois',
    '5. Antes e depois',
    '5. Before and after',
    '5. Antes y después',
    '5. Avant et après',
  ],
  compareHow: [
    'Ligue o contador em Configurações › Jogo › Telemetria. Jogue 5 minutos do mesmo jeito antes e depois de mudar os ajustes.',
    'Ligue o contador em Definições › Jogo › Telemetria. Jogue 5 minutos da mesma forma antes e depois de mudar as definições.',
    'Turn on the counter in Settings › Game › Telemetry. Play 5 minutes the same way before and after changing settings.',
    'Activa el contador en Configuración › Juego › Telemetría. Juega 5 minutos igual antes y después de cambiar los ajustes.',
    'Activez le compteur dans Paramètres › Jeu › Télémétrie. Jouez 5 minutes de la même façon avant et après.',
  ],
  before: ['FPS antes', 'FPS antes', 'FPS before', 'FPS antes', 'FPS avant'],
  after: ['FPS depois', 'FPS depois', 'FPS after', 'FPS después', 'FPS après'],
  better: [
    '{n}% mais FPS',
    '{n}% mais FPS',
    '{n}% more FPS',
    '{n}% más FPS',
    '{n} % de FPS en plus',
  ],
  worse: [
    '{n}% menos FPS. Desfaça a última mudança e meça de novo.',
    '{n}% menos FPS. Desfaça a última mudança e meça de novo.',
    '{n}% less FPS. Undo the last change and measure again.',
    '{n}% menos FPS. Deshaz el último cambio y mide otra vez.',
    '{n} % de FPS en moins. Annulez le dernier changement et mesurez à nouveau.',
  ],
  same: ['Sem diferença', 'Sem diferença', 'No difference', 'Sin diferencia', 'Aucune différence'],
  disclaimer: [
    'O ganho varia de PC para PC. Estes ajustes não substituem uma peça que já está no limite.',
    'O ganho varia de PC para PC. Estes ajustes não substituem uma peça que já está no limite.',
    'Gains vary from PC to PC. Settings cannot replace hardware that is already at its limit.',
    'La mejora varía según el PC. Los ajustes no reemplazan una pieza que ya está al límite.',
    'Le gain varie d’un PC à l’autre. Les réglages ne remplacent pas un composant déjà à sa limite.',
  ],
} satisfies Record<string, T5>;

const STEPS: T5[] = [
  [
    'Baixe os arquivos.',
    'Descarregue os ficheiros.',
    'Download the files.',
    'Descarga los archivos.',
    'Téléchargez les fichiers.',
  ],
  [
    'Na Steam, clique com o botão direito em Counter-Strike 2 › Gerenciar › Explorar arquivos locais. Abra game › csgo › cfg e coloque os arquivos lá.',
    'Na Steam, clique com o botão direito em Counter-Strike 2 › Gerir › Explorar ficheiros locais. Abra game › csgo › cfg e coloque lá os ficheiros.',
    'In Steam, right-click Counter-Strike 2 › Manage › Browse local files. Open game › csgo › cfg and drop the files there.',
    'En Steam, clic derecho en Counter-Strike 2 › Administrar › Ver archivos locales. Abre game › csgo › cfg y pon los archivos ahí.',
    'Dans Steam, clic droit sur Counter-Strike 2 › Gérer › Parcourir les fichiers locaux. Ouvrez game › csgo › cfg et déposez-y les fichiers.',
  ],
  [
    'Ative o console em Configurações › Jogo e abra com a tecla ~ (ou a que você definir).',
    'Ative a consola em Definições › Jogo e abra-a com a tecla ~ (ou a que definir).',
    'Enable the console in Settings › Game and open it with ~ (or the key you choose).',
    'Activa la consola en Configuración › Juego y ábrela con la tecla ~ (o la que elijas).',
    'Activez la console dans Paramètres › Jeu et ouvrez-la avec ~ (ou la touche de votre choix).',
  ],
  [
    'Para aplicar os seus ajustes, digite: exec gamepro_settings',
    'Para aplicar os seus ajustes, escreva: exec gamepro_settings',
    'To apply your settings, type: exec gamepro_settings',
    'Para aplicar tus ajustes, escribe: exec gamepro_settings',
    'Pour appliquer vos réglages, tapez : exec gamepro_settings',
  ],
  [
    'Para treinar, abra um mapa sozinho em Treino e digite: exec gamepro_practice. Não funciona em partidas oficiais.',
    'Para treinar, abra um mapa sozinho em Treino e escreva: exec gamepro_practice. Não funciona em partidas oficiais.',
    'To practice, open a map alone in Practice and type: exec gamepro_practice. It does not work in official matches.',
    'Para practicar, abre un mapa solo en Práctica y escribe: exec gamepro_practice. No funciona en partidas oficiales.',
    'Pour vous entraîner, ouvrez une carte seul en Entraînement et tapez : exec gamepro_practice. Cela ne marche pas en match officiel.',
  ],
];

const CHECKLIST: T5[] = [
  [
    'O Windows está usando a taxa máxima do monitor (Configurações › Sistema › Tela › Tela avançada).',
    'O Windows está a usar a taxa máxima do monitor (Definições › Sistema › Ecrã › Ecrã avançado).',
    'Windows is using your monitor’s top refresh rate (Settings › System › Display › Advanced display).',
    'Windows usa la frecuencia máxima del monitor (Configuración › Sistema › Pantalla › Pantalla avanzada).',
    'Windows utilise la fréquence maximale de l’écran (Paramètres › Système › Écran › Affichage avancé).',
  ],
  [
    'O driver da placa de vídeo está atualizado.',
    'O controlador da placa gráfica está atualizado.',
    'The graphics driver is up to date.',
    'El controlador de la tarjeta gráfica está actualizado.',
    'Le pilote de la carte graphique est à jour.',
  ],
  [
    'Navegador, gravação de tela e sobreposições estão fechados.',
    'Navegador, gravação de ecrã e sobreposições estão fechados.',
    'Browser, screen recording and overlays are closed.',
    'El navegador, la grabación de pantalla y las superposiciones están cerrados.',
    'Navigateur, enregistrement d’écran et overlays sont fermés.',
  ],
  [
    'Notebook na tomada e com o plano de energia em desempenho.',
    'Portátil ligado à corrente e com o plano de energia em desempenho.',
    'Laptop plugged in and set to a performance power plan.',
    'Portátil enchufado y con el plan de energía en rendimiento.',
    'Ordinateur portable branché, mode d’alimentation sur performances.',
  ],
  [
    'O jogo está num SSD com espaço livre.',
    'O jogo está num SSD com espaço livre.',
    'The game is on an SSD with free space.',
    'El juego está en un SSD con espacio libre.',
    'Le jeu est sur un SSD avec de l’espace libre.',
  ],
  [
    'Steam › Propriedades do CS2 › Arquivos instalados › verificar integridade, sem erros.',
    'Steam › Propriedades do CS2 › Ficheiros instalados › verificar integridade, sem erros.',
    'Steam › CS2 Properties › Installed Files › verify integrity, no errors.',
    'Steam › Propiedades de CS2 › Archivos instalados › verificar integridad, sin errores.',
    'Steam › Propriétés de CS2 › Fichiers installés › vérifier l’intégrité, sans erreur.',
  ],
];
export const CONFIG_TEXTS: T5[] = [...Object.values(UI), ...STEPS, ...CHECKLIST];

type Tier = 'low' | 'mid' | 'high';
/** Nome do menu em inglês → valor em cada tipo de PC. `native` é traduzido. */
const VIDEO: [string, Record<Tier, string>][] = [
  ['Display Mode', { low: 'Fullscreen', mid: 'Fullscreen', high: 'Fullscreen' }],
  ['Resolution', { low: '1280×960', mid: 'native', high: 'native' }],
  ['Boost Player Contrast', { low: 'Enabled', mid: 'Enabled', high: 'Enabled' }],
  ['Wait for Vertical Sync', { low: 'Disabled', mid: 'Disabled', high: 'Disabled' }],
  ['NVIDIA Reflex (NVIDIA)', { low: 'Enabled', mid: 'Enabled', high: 'Enabled' }],
  ['Multisampling Anti-Aliasing', { low: 'None', mid: 'CMAA2', high: '4x MSAA' }],
  ['Global Shadow Quality', { low: 'Low', mid: 'Medium', high: 'High' }],
  ['Model / Texture Detail', { low: 'Low', mid: 'Low', high: 'Medium' }],
  ['Shader Detail', { low: 'Low', mid: 'Low', high: 'Low' }],
  ['Particle Detail', { low: 'Low', mid: 'Low', high: 'Low' }],
  ['Ambient Occlusion', { low: 'Disabled', mid: 'Disabled', high: 'Disabled' }],
  ['High Dynamic Range', { low: 'Performance', mid: 'Performance', high: 'Quality' }],
  [
    'FidelityFX Super Resolution',
    {
      low: 'Disabled (Highest Quality)',
      mid: 'Disabled (Highest Quality)',
      high: 'Disabled (Highest Quality)',
    },
  ],
];

/** Conferido em 02/01/2027 com guias que testaram os comandos no CS2 atual. */
export const PRACTICE_CFG = `// GamePro - gamepro_practice.cfg
sv_cheats 1
bot_kick
mp_warmup_end
mp_limitteams 0
mp_autoteambalance 0
mp_freezetime 0
mp_roundtime 60
mp_roundtime_defuse 60
mp_buytime 9999
mp_buy_anywhere 1
mp_maxmoney 60000
mp_startmoney 60000
sv_infinite_ammo 1
ammo_grenade_limit_total 5
sv_grenade_trajectory_prac_pipreview 1
sv_grenade_trajectory_prac_trailtime 8
sv_showimpacts 1
mp_restartgame 1
`;

export function configBody(l: Locale): string {
  const t = (x: T5) => e(pick(x, l));
  const table = (tier: Tier) =>
    `<table class="bt-table" data-tier="${tier}"${tier === 'mid' ? '' : ' hidden'}><thead><tr><th scope="col">${t(UI.setting)}</th><th scope="col">${t(UI.value)}</th></tr></thead><tbody>${VIDEO.map(
      ([name, v]) =>
        `<tr><th scope="row">${e(name)}</th><td>${v[tier] === 'native' ? t(UI.native) : e(v[tier])}</td></tr>`,
    ).join('')}</tbody></table>`;
  const num = (id: string, value: string, step: string) =>
    `<input id="${id}" type="number" inputmode="decimal" min="0" step="${step}" value="${value}">`;
  const key = (id: string, name: string) =>
    field(`bt-${id}`, name, `<input id="bt-${id}" maxlength="6" autocomplete="off">`);
  const file = (id: string, name: string, label: T5) =>
    `<div class="bt-file"><div><strong>${name}</strong><span>${t(label)}</span></div><button class="btn btn-ghost" type="button" data-file="${id}">${t(UI.download)}</button></div><details class="bt-src"><summary>${name}</summary><pre data-src="${id}"></pre></details>`;
  return tool(
    'config',
    { ui: texts(UI, l), practice: PRACTICE_CFG },
    l,
    [
      card(
        pick(UI.video, l),
        `${field(
          'bt-tier',
          pick(UI.pc, l),
          select(
            'bt-tier',
            [
              ['low', pick(UI.low, l)],
              ['mid', pick(UI.mid, l)],
              ['high', pick(UI.high, l)],
            ],
            'mid',
          ),
        )}<p class="hint">${t(UI.menu)}</p>${table('low')}${table('mid')}${table('high')}<p class="hint">${t(UI.shadowNote)}</p>`,
      ),
      card(
        pick(UI.sens, l),
        `<div class="bt-row">${field('bt-dpi', pick(UI.dpi, l), num('bt-dpi', '800', '50'))}${field('bt-sens', pick(UI.ingame, l), num('bt-sens', '1', '0.01'))}</div><p class="bt-big" data-sens-out aria-live="polite"></p><p class="hint">${t(UI.sensNote)}</p>`,
      ),
      card(
        pick(UI.files, l),
        `${field('bt-cap', pick(UI.cap, l), num('bt-cap', '0', '1'))}<p class="hint">${t(UI.keys)}</p><div class="bt-row">${key('k6', 'HE')}${key('k7', 'Flash')}${key('k8', 'Smoke')}${key('k10', 'Molotov')}</div><p class="bt-warn" data-key-out aria-live="polite"></p>${file('personal', 'gamepro_settings.cfg', UI.personal)}${file('practice', 'gamepro_practice.cfg', UI.practice)}<h3>${t(UI.how)}</h3><ol class="bt-steps">${STEPS.map((x) => `<li>${t(x)}</li>`).join('')}</ol>`,
      ),
      card(
        pick(UI.check, l),
        checks(
          'check',
          CHECKLIST.map((x) => pick(x, l)),
        ),
      ),
      card(
        pick(UI.compare, l),
        `<p>${t(UI.compareHow)}</p><div class="bt-row">${field('bt-before', pick(UI.before, l), num('bt-before', '', '1'))}${field('bt-after', pick(UI.after, l), num('bt-after', '', '1'))}</div><p class="bt-big" data-fps-out aria-live="polite"></p><p class="hint">${t(UI.disclaimer)}</p>`,
      ),
    ].join('\n'),
  );
}
