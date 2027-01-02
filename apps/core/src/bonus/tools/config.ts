/** Kit de configuração: vídeo por tipo de PC, sensibilidade, arquivos .cfg e antes/depois do FPS. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { checks, keyInput, panel, tabs, texts, tiles, tool } from './shared.js';

const UI = {
  video: [
    'Ajustes de vídeo',
    'Definições de vídeo',
    'Video settings',
    'Ajustes de video',
    'Réglages vidéo',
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
  sens: ['Sensibilidade', 'Sensibilidade', 'Sensitivity', 'Sensibilidad', 'Sensibilité'],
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
    'Arquivos prontos',
    'Ficheiros prontos',
    'Ready-made files',
    'Archivos listos',
    'Fichiers prêts',
  ],
  cap: [
    'Limite de FPS (0 = sem limite)',
    'Limite de FPS (0 = sem limite)',
    'FPS limit (0 = no limit)',
    'Límite de FPS (0 = sin límite)',
    'Limite de FPS (0 = sans limite)',
  ],
  keys: [
    'Teclas das granadas (opcional)',
    'Teclas das granadas (opcional)',
    'Grenade keys (optional)',
    'Teclas de granadas (opcional)',
    'Touches des grenades (facultatif)',
  ],
  keysHow: [
    'Clique e aperte uma letra, um número ou um botão lateral do mouse. Apague para manter a sua. A tecla escolhida perde a função anterior.',
    'Clique e prima uma letra, um número ou um botão lateral do rato. Apague para manter a sua. A tecla escolhida perde a função anterior.',
    'Click and press a letter, a number or a side mouse button. Clear it to keep yours. The key loses its previous function.',
    'Haz clic y pulsa una letra, un número o un botón lateral del ratón. Bórrala para mantener la tuya. La tecla pierde su función anterior.',
    'Cliquez et appuyez sur une lettre, un chiffre ou un bouton latéral de la souris. Effacez pour garder la vôtre. La touche perd son ancienne fonction.',
  ],
  tabVideo: ['Vídeo', 'Vídeo', 'Video', 'Video', 'Vidéo'],
  tabFix: ['Travadas', 'Engasgos', 'Stutter', 'Tirones', 'Saccades'],
  tabFps: ['FPS', 'FPS', 'FPS', 'FPS', 'FPS'],
  tabFiles: ['Arquivos', 'Ficheiros', 'Files', 'Archivos', 'Fichiers'],
  view: [
    'Ver o conteúdo',
    'Ver o conteúdo',
    'View contents',
    'Ver el contenido',
    'Voir le contenu',
  ],
  commands: [
    'Comandos do console',
    'Comandos da consola',
    'Console commands',
    'Comandos de la consola',
    'Commandes de la console',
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
    'Se o jogo ainda trava',
    'Se o jogo ainda engasga',
    'If it still stutters',
    'Si aún hay tirones',
    'Si ça saccade encore',
  ],
  compare: [
    'Antes e depois',
    'Antes e depois',
    'Before and after',
    'Antes y después',
    'Avant et après',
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
  /** "Fraco: placa integrada" → rótulo e explicação. */
  const split = (x: T5) => {
    const [label = '', hint = ''] = pick(x, l).split(/\s?: /);
    return { label, hint: hint.charAt(0).toUpperCase() + hint.slice(1) };
  };
  const list = (tier: Tier) =>
    `<dl class="specs" data-tier="${tier}"${tier === 'mid' ? '' : ' hidden'}>${VIDEO.map(
      ([name, v]) =>
        `<div><dt>${e(name)}</dt><dd>${v[tier] === 'native' ? t(UI.native) : e(v[tier])}</dd></div>`,
    ).join('')}</dl>`;
  const num = (id: string, label: T5, value: string, step: string) =>
    `<label class="num"><span>${t(label)}</span><input id="${id}" type="number" inputmode="decimal" min="0" step="${step}" value="${value}"></label>`;
  const file = (id: string, name: string, label: T5) =>
    `<article class="file"><div><strong>${name}</strong><p>${t(label)}</p></div><button class="btn" type="button" data-file="${id}">${t(UI.download)}</button><details><summary>${t(UI.view)}</summary><pre data-src="${id}"></pre></details></article>`;
  return tool(
    'config',
    { ui: texts(UI, l), practice: PRACTICE_CFG },
    l,
    `${tabs([
      ['video', pick(UI.tabVideo, l)],
      ['sens', pick(UI.sens, l)],
      ['files', pick(UI.tabFiles, l)],
      ['fix', pick(UI.tabFix, l)],
      ['fps', pick(UI.tabFps, l)],
    ])}
<div class="panels">
${panel(
  'video',
  pick(UI.video, l),
  `${tiles(
    'tier',
    pick(UI.pc, l),
    [
      { value: 'low', ...split(UI.low) },
      { value: 'mid', ...split(UI.mid) },
      { value: 'high', ...split(UI.high) },
    ],
    'mid',
    'stack',
  )}<p class="note">${t(UI.menu)}</p>${list('low')}${list('mid')}${list('high')}<p class="note">${t(UI.shadowNote)}</p>`,
  true,
)}
${panel(
  'sens',
  pick(UI.sens, l),
  `<div class="grid2">${num('bt-dpi', UI.dpi, '800', '50')}${num('bt-sens', UI.ingame, '1', '0.01')}</div>
<div class="grid2 readouts" aria-live="polite"><p class="readout"><strong data-edpi></strong><span>eDPI</span></p><p class="readout"><strong data-cm></strong><span>${t(UI.turn)}</span></p></div>
<p class="note">${t(UI.sensNote)}</p>`,
)}
${panel(
  'files',
  pick(UI.files, l),
  `<div class="grid2">${num('bt-cap', UI.cap, '0', '1')}</div>
<h3>${t(UI.keys)}</h3><p class="note">${t(UI.keysHow)}</p>
<div class="keys">${keyInput('bt-k6', 'HE')}${keyInput('bt-k7', 'Flash')}${keyInput('bt-k8', 'Smoke')}${keyInput('bt-k10', 'Molotov')}</div><p class="warn" data-key-out aria-live="polite"></p>
<div class="files">${file('personal', 'gamepro_settings.cfg', UI.personal)}${file('practice', 'gamepro_practice.cfg', UI.practice)}</div>
<h3>${t(UI.how)}</h3><ol class="how">${STEPS.map((x) => `<li>${t(x)}</li>`).join('')}</ol>
<h3>${t(UI.commands)}</h3><div class="row"><button class="cmd" type="button" data-copy="exec gamepro_settings">exec gamepro_settings</button><button class="cmd" type="button" data-copy="exec gamepro_practice">exec gamepro_practice</button></div>`,
)}
${panel(
  'fix',
  pick(UI.check, l),
  `<div class="bar" data-check-bar><i></i></div>${checks(
    'check',
    CHECKLIST.map((x) => pick(x, l)),
  )}`,
)}
${panel(
  'fps',
  pick(UI.compare, l),
  `<p class="lead">${t(UI.compareHow)}</p><div class="grid2">${num('bt-before', UI.before, '', '1')}${num('bt-after', UI.after, '', '1')}</div>
<div class="versus" data-versus hidden><div class="bar"><i></i></div><div class="bar is-b"><i></i></div></div><p class="result" data-fps-out aria-live="polite"></p><p class="note">${t(UI.disclaimer)}</p>`,
)}
</div>`,
  );
}
