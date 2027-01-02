/** Calls de bolso: frases curtas de jogo nos idiomas da GamePro, com áudio do navegador e atalhos de chat. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { texts, tool } from './shared.js';

const UI = {
  all: ['Todas', 'Todas', 'All', 'Todas', 'Toutes'],
  team: [
    'Idioma do seu time',
    'Idioma da sua equipa',
    'Your team’s language',
    'Idioma de tu equipo',
    'Langue de votre équipe',
  ],
  search: ['Buscar frase', 'Procurar frase', 'Find a line', 'Buscar frase', 'Chercher une phrase'],
  tip: [
    'Toque na frase para copiar e colar no chat do time. A estrela manda a frase para os atalhos.',
    'Toque na frase para a copiar e colar no chat da equipa. A estrela envia a frase para os atalhos.',
    'Tap a line to copy it and paste it in team chat. The star adds it to your key binds.',
    'Toca la frase para copiarla y pegarla en el chat del equipo. La estrella la agrega a los atajos.',
    'Touchez une phrase pour la copier et la coller dans le chat d’équipe. L’étoile l’ajoute aux raccourcis.',
  ],
  hear: ['Ouvir', 'Ouvir', 'Listen', 'Escuchar', 'Écouter'],
  fav: [
    'Adicionar aos atalhos',
    'Adicionar aos atalhos',
    'Add to key binds',
    'Agregar a los atajos',
    'Ajouter aux raccourcis',
  ],
  none: [
    'Nenhuma frase encontrada.',
    'Nenhuma frase encontrada.',
    'No lines found.',
    'No se encontraron frases.',
    'Aucune phrase trouvée.',
  ],
  binds: [
    'Atalhos de teclado',
    'Atalhos de teclado',
    'Key binds',
    'Atajos de teclado',
    'Raccourcis clavier',
  ],
  bindsHow: [
    'Clique em cada campo e aperte uma tecla livre: uma letra, um número ou um botão lateral do mouse. Ela perde a função anterior.',
    'Clique em cada campo e prima uma tecla livre: uma letra, um número ou um botão lateral do rato. Ela perde a função anterior.',
    'Click each box and press a free key: a letter, a number or a side mouse button. The key loses its previous function.',
    'Haz clic en cada campo y pulsa una tecla libre: una letra, un número o un botón lateral del ratón. Pierde su función anterior.',
    'Cliquez sur chaque case et appuyez sur une touche libre : lettre, chiffre ou bouton latéral de la souris. Elle perd son ancienne fonction.',
  ],
  bindsInstall: [
    'Coloque o arquivo em game › csgo › cfg e digite no console:',
    'Coloque o ficheiro em game › csgo › cfg e escreva na consola:',
    'Put the file in game › csgo › cfg and type in the console:',
    'Pon el archivo en game › csgo › cfg y escribe en la consola:',
    'Placez le fichier dans game › csgo › cfg et tapez dans la console :',
  ],
  empty: [
    'Marque uma frase com a estrela para criar um atalho.',
    'Marque uma frase com a estrela para criar um atalho.',
    'Star a line to create a key bind.',
    'Marca una frase con la estrella para crear un atajo.',
    'Ajoutez une étoile à une phrase pour créer un raccourci.',
  ],
  remove: ['Remover', 'Remover', 'Remove', 'Eliminar', 'Supprimer'],
  key: ['Tecla', 'Tecla', 'Key', 'Tecla', 'Touche'],
  download: ['Baixar', 'Descarregar', 'Download', 'Descargar', 'Télécharger'],
} satisfies Record<string, T5>;

const GROUPS: { title: T5; lines: T5[] }[] = [
  {
    title: ['Informação', 'Informação', 'Info', 'Información', 'Infos'],
    lines: [
      ['Um no A', 'Um no A', 'One A', 'Uno en A', 'Un en A'],
      ['Um no B', 'Um no B', 'One B', 'Uno en B', 'Un en B'],
      ['Um no meio', 'Um no meio', 'One mid', 'Uno en medio', 'Un au mid'],
      [
        'Estão entrando no A',
        'Estão a entrar no A',
        'They’re going A',
        'Están entrando en A',
        'Ils rentrent en A',
      ],
      [
        'Estão entrando no B',
        'Estão a entrar no B',
        'They’re going B',
        'Están entrando en B',
        'Ils rentrent en B',
      ],
      [
        'Ele está com pouca vida',
        'Ele está com pouca vida',
        'He’s low',
        'Está tocado',
        'Il est low',
      ],
      ['Ele está de AWP', 'Ele está de AWP', 'He has an AWP', 'Tiene AWP', 'Il a l’AWP'],
      [
        'Ele está nas suas costas',
        'Ele está nas tuas costas',
        'He’s behind you',
        'Está detrás de ti',
        'Il est derrière toi',
      ],
      ['Ouvi passos', 'Ouvi passos', 'I hear steps', 'Escucho pasos', 'J’entends des pas'],
      ['Não vi ninguém', 'Não vi ninguém', 'I see no one', 'No veo a nadie', 'Je ne vois personne'],
      [
        'A bomba está no chão',
        'A bomba está no chão',
        'Bomb is down',
        'La bomba está en el suelo',
        'La bombe est au sol',
      ],
    ],
  },
  {
    title: ['Jogada', 'Jogada', 'Play', 'Jugada', 'Action'],
    lines: [
      [
        'Vamos A juntos',
        'Vamos A juntos',
        'Let’s go A together',
        'Vamos A juntos',
        'On va A ensemble',
      ],
      [
        'Vamos B juntos',
        'Vamos B juntos',
        'Let’s go B together',
        'Vamos B juntos',
        'On va B ensemble',
      ],
      [
        'Devagar, sem barulho',
        'Devagar, sem barulho',
        'Slow, no noise',
        'Despacio, sin ruido',
        'Doucement, sans bruit',
      ],
      [
        'Espera o time',
        'Espera pela equipa',
        'Wait for the team',
        'Espera al equipo',
        'Attends l’équipe',
      ],
      [
        'Vou entrar, vem comigo',
        'Vou entrar, vem comigo',
        'I’m going in, follow me',
        'Voy a entrar, sígueme',
        'J’entre, suis-moi',
      ],
      [
        'Joga uma flash para mim',
        'Manda uma flash para mim',
        'Flash for me',
        'Tírame una flash',
        'Flash pour moi',
      ],
      [
        'Smoke, por favor',
        'Smoke, por favor',
        'Smoke, please',
        'Smoke, por favor',
        'Smoke, s’il te plaît',
      ],
      [
        'Segura a posição',
        'Segura a posição',
        'Hold your position',
        'Mantén la posición',
        'Tiens ta position',
      ],
      [
        'Preciso de ajuda',
        'Preciso de ajuda',
        'I need help',
        'Necesito ayuda',
        'J’ai besoin d’aide',
      ],
      [
        'Não abre, espera',
        'Não abras, espera',
        'Don’t peek, wait',
        'No te asomes, espera',
        'Ne peek pas, attends',
      ],
    ],
  },
  {
    title: ['Bomba', 'Bomba', 'Bomb', 'Bomba', 'Bombe'],
    lines: [
      [
        'Planta, eu cubro',
        'Planta, eu cubro',
        'Plant, I’ll cover',
        'Planta, yo cubro',
        'Pose, je couvre',
      ],
      [
        'Desarma, eu cubro',
        'Desarma, eu cubro',
        'Defuse, I’ll cover',
        'Desactiva, yo cubro',
        'Désamorce, je couvre',
      ],
      ['Retake juntos', 'Retake juntos', 'Retake together', 'Retake juntos', 'Retake ensemble'],
      [
        'Não dá tempo, salva',
        'Não dá tempo, salva',
        'No time, save',
        'No hay tiempo, guarda',
        'Pas le temps, save',
      ],
    ],
  },
  {
    title: ['Dinheiro', 'Dinheiro', 'Money', 'Dinero', 'Argent'],
    lines: [
      ['Eco neste round', 'Eco nesta ronda', 'Eco this round', 'Eco esta ronda', 'Éco ce round'],
      ['Compra completa', 'Compra completa', 'Full buy', 'Compra completa', 'Full buy'],
      [
        'Force neste round',
        'Force nesta ronda',
        'Force this round',
        'Forzamos esta ronda',
        'On force ce round',
      ],
      [
        'Alguém me dropa uma arma?',
        'Alguém me dropa uma arma?',
        'Can someone drop me a gun?',
        '¿Alguien me dropea un arma?',
        'Quelqu’un peut me drop une arme ?',
      ],
      ['Guarda a arma', 'Guarda a arma', 'Save the gun', 'Guarda el arma', 'Garde l’arme'],
    ],
  },
  {
    title: [
      'Clima do time',
      'Ambiente da equipa',
      'Team mood',
      'Ambiente del equipo',
      'Ambiance d’équipe',
    ],
    lines: [
      ['Boa jogada!', 'Boa jogada!', 'Nice one!', '¡Buena jugada!', 'Bien joué !'],
      [
        'Foi mal, erro meu',
        'Desculpa, erro meu',
        'My bad',
        'Perdón, error mío',
        'Désolé, c’est ma faute',
      ],
      [
        'Tudo bem, próximo round',
        'Tudo bem, próxima ronda',
        'All good, next round',
        'Tranquilo, siguiente ronda',
        'Pas grave, round suivant',
      ],
      [
        'Ainda dá, foco',
        'Ainda dá, foco',
        'We can still win, focus',
        'Aún se puede, foco',
        'C’est encore jouable, on se concentre',
      ],
      [
        'Só informação agora, por favor',
        'Só informação agora, por favor',
        'Only info now, please',
        'Solo información ahora, por favor',
        'Juste les infos maintenant, s’il vous plaît',
      ],
      [
        'Bom jogo, pessoal',
        'Bom jogo, pessoal',
        'Good game, everyone',
        'Buena partida, gente',
        'Bonne partie, tout le monde',
      ],
    ],
  },
];
export const CALLS_TEXTS: T5[] = [
  ...Object.values(UI),
  ...GROUPS.flatMap((g) => [g.title, ...g.lines]),
];

/** Idioma, nome, voz do navegador e bandeira. */
const LANGS: [Locale, string, string, string][] = [
  ['en', 'English', 'en-US', 'us'],
  ['es', 'Español', 'es-ES', 'es'],
  ['fr', 'Français', 'fr-FR', 'fr'],
  ['pt-BR', 'Português (BR)', 'pt-BR', 'br'],
  ['pt-PT', 'Português (PT)', 'pt-PT', 'pt'],
];

export function callsBody(l: Locale): string {
  const mine = (x: T5) => pick(x, l);
  const others = LANGS.filter(([k]) => k !== l);
  const data = {
    ui: texts(UI, l),
    speech: Object.fromEntries(LANGS.map(([k, , s]) => [k, s])),
    groups: GROUPS.map((g) => ({
      title: mine(g.title),
      lines: g.lines.map((x) => ({
        me: mine(x),
        to: Object.fromEntries(others.map(([k]) => [k, pick(x, k)])),
      })),
    })),
  };
  return tool(
    'calls',
    data,
    l,
    `<div class="call-bar">
<fieldset class="langs"><legend class="sr-only">${e(mine(UI.team))}</legend>${others
      .map(
        ([k, n, , flag], i) =>
          `<label><input type="radio" name="lang" value="${k}"${i ? '' : ' checked'}><span><img src="/assets/flags/${flag}.svg" alt="" width="24" height="18">${e(n)}</span></label>`,
      )
      .join('')}</fieldset>
<input id="bt-q" type="search" autocomplete="off" aria-label="${e(mine(UI.search))}" placeholder="${e(mine(UI.search))}">
</div>
<div class="chips" data-chips></div>
<p class="note" data-tip>${e(mine(UI.tip))}</p>
<div data-lines></div>
<section class="binds" data-binds-view hidden><h2>${e(mine(UI.binds))}</h2><p class="lead">${e(mine(UI.bindsHow))}</p><div data-binds></div>
<div data-binds-out hidden><button class="btn btn-lg" type="button" data-binds-file>${e(mine(UI.download))} gamepro_calls.cfg</button><p class="note">${e(mine(UI.bindsInstall))}</p><button class="cmd" type="button" data-copy="exec gamepro_calls">exec gamepro_calls</button></div></section>`,
  );
}
