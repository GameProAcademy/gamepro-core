/** Plano de treino de 30 dias: a pessoa escolhe tempo, foco e mapa; o plano é montado no navegador. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { ring, texts, tiles, tool } from './shared.js';

/** Mapas do Premier (Season 5, desde 08/07/2026). Mudou o conjunto na Valve, muda aqui. */
export const MAPS = ['Mirage', 'Dust II', 'Inferno', 'Nuke', 'Ancient', 'Anubis', 'Cache'];

const UI = {
  lead: [
    'Três escolhas e os seus 30 dias ficam prontos.',
    'Três escolhas e os seus 30 dias ficam prontos.',
    'Three choices and your 30 days are ready.',
    'Tres elecciones y tus 30 días quedan listos.',
    'Trois choix et vos 30 jours sont prêts.',
  ],
  free: ['Livre', 'Livre', 'No timer', 'Libre', 'Libre'],
  dayDone: [
    'Dia {n} concluído',
    'Dia {n} concluído',
    'Day {n} done',
    'Día {n} completado',
    'Jour {n} terminé',
  ],
  blocks: ['Etapas de hoje', 'Etapas de hoje', 'Today’s steps', 'Etapas de hoy', 'Étapes du jour'],
  setup: [
    'Monte o seu plano',
    'Monte o seu plano',
    'Build your plan',
    'Arma tu plan',
    'Créez votre plan',
  ],
  time: ['Tempo por dia', 'Tempo por dia', 'Time per day', 'Tiempo por día', 'Temps par jour'],
  focus: ['Foco', 'Foco', 'Focus', 'Enfoque', 'Objectif'],
  map: ['Mapa principal', 'Mapa principal', 'Main map', 'Mapa principal', 'Carte principale'],
  create: ['Criar plano', 'Criar plano', 'Create plan', 'Crear plan', 'Créer le plan'],
  restart: [
    'Criar outro plano',
    'Criar outro plano',
    'Start a new plan',
    'Crear otro plan',
    'Créer un autre plan',
  ],
  sure: [
    'O progresso atual será apagado. Continuar?',
    'O progresso atual será apagado. Continuar?',
    'Your current progress will be erased. Continue?',
    'Se borrará tu progreso actual. ¿Continuar?',
    'Votre progression actuelle sera effacée. Continuer ?',
  ],
  progress: [
    '{n} de 30 dias',
    '{n} de 30 dias',
    '{n} of 30 days',
    '{n} de 30 días',
    '{n} jours sur 30',
  ],
  day: ['Dia {n}', 'Dia {n}', 'Day {n}', 'Día {n}', 'Jour {n}'],
  done: [
    'Concluir o dia',
    'Concluir o dia',
    'Mark day as done',
    'Completar el día',
    'Terminer la journée',
  ],
  undo: [
    'Desmarcar o dia',
    'Desmarcar o dia',
    'Unmark day',
    'Desmarcar el día',
    'Décocher la journée',
  ],
  start: [
    'Iniciar cronômetro',
    'Iniciar cronómetro',
    'Start timer',
    'Iniciar cronómetro',
    'Lancer le chrono',
  ],
  pause: ['Pausar', 'Pausar', 'Pause', 'Pausar', 'Pause'],
  resume: ['Continuar', 'Continuar', 'Resume', 'Continuar', 'Reprendre'],
  next: ['Próximo bloco', 'Bloco seguinte', 'Next block', 'Siguiente bloque', 'Bloc suivant'],
  timeUp: [
    'Treino completo!',
    'Treino completo!',
    'Session complete!',
    '¡Entrenamiento completo!',
    'Séance terminée !',
  ],
  all: ['Os 30 dias', 'Os 30 dias', 'All 30 days', 'Los 30 días', 'Les 30 jours'],
  finished: [
    'Você completou os 30 dias. Crie outro plano com um foco ou mapa diferente.',
    'Completou os 30 dias. Crie outro plano com um foco ou mapa diferente.',
    'You finished all 30 days. Start a new plan with a different focus or map.',
    'Completaste los 30 días. Crea otro plan con un enfoque o mapa diferente.',
    'Vous avez terminé les 30 jours. Créez un autre plan avec un objectif ou une carte différente.',
  ],
  warm: ['Aquecimento', 'Aquecimento', 'Warm-up', 'Calentamiento', 'Échauffement'],
  main: [
    'Treino principal',
    'Treino principal',
    'Main drill',
    'Ejercicio principal',
    'Exercice principal',
  ],
  review: ['Revisão', 'Revisão', 'Review', 'Revisión', 'Bilan'],
  match: ['Dia de partida', 'Dia de partida', 'Match day', 'Día de partida', 'Jour de match'],
  aim: ['Mira', 'Mira', 'Aim', 'Puntería', 'Visée'],
  util: ['Granadas', 'Granadas', 'Utility', 'Granadas', 'Utilitaires'],
  dec: ['Decisão', 'Decisão', 'Decisions', 'Decisiones', 'Décisions'],
  base: ['Ponto de partida', 'Ponto de partida', 'Baseline', 'Punto de partida', 'Point de départ'],
  end: ['Comparação final', 'Comparação final', 'Final check', 'Comparación final', 'Bilan final'],
  balanced: ['Equilibrado', 'Equilibrado', 'Balanced', 'Equilibrado', 'Équilibré'],
} satisfies Record<string, T5>;

const WARM: T5[] = [
  [
    'No Aim Botz, acerte só na cabeça, um tiro por vez. Priorize a precisão, não a velocidade.',
    'No Aim Botz, acerte só na cabeça, um tiro de cada vez. Dê prioridade à precisão, não à velocidade.',
    'On Aim Botz, go for headshots only, one bullet at a time. Accuracy before speed.',
    'En Aim Botz, dispara solo a la cabeza, una bala a la vez. Precisión antes que velocidad.',
    'Sur Aim Botz, visez uniquement la tête, une balle à la fois. La précision avant la vitesse.',
  ],
  [
    'Ande de lado, pare com a tecla oposta e só então atire. Repita para os dois lados.',
    'Ande de lado, pare com a tecla oposta e só então dispare. Repita para os dois lados.',
    'Strafe, stop with the opposite key, then shoot. Repeat in both directions.',
    'Muévete de lado, frena con la tecla opuesta y solo entonces dispara. Repite hacia ambos lados.',
    'Déplacez-vous de côté, arrêtez-vous avec la touche opposée, puis tirez. Répétez des deux côtés.',
  ],
  [
    'Deathmatch com um só objetivo: manter a mira na altura da cabeça o tempo todo.',
    'Deathmatch com um só objetivo: manter a mira à altura da cabeça o tempo todo.',
    'Deathmatch with a single goal: keep your crosshair at head height the whole time.',
    'Deathmatch con un solo objetivo: mantener la mira a la altura de la cabeza todo el tiempo.',
    'Deathmatch avec un seul objectif : garder le viseur à hauteur de tête en permanence.',
  ],
];

const DRILLS: Record<'aim' | 'util' | 'dec', T5[]> = {
  aim: [
    [
      'Prefire em {map} no Yprac: faça a mesma rota até passar limpo três vezes seguidas.',
      'Prefire em {map} no Yprac: faça a mesma rota até a completar sem falhas três vezes seguidas.',
      'Prefire on {map} in Yprac: run the same route until you clear it cleanly three times in a row.',
      'Prefire en {map} con Yprac: repite la misma ruta hasta completarla limpia tres veces seguidas.',
      'Prefire sur {map} dans Yprac : refaites le même parcours jusqu’à le réussir trois fois de suite.',
    ],
    [
      'Spray de AK-47 na parede, só os 10 primeiros tiros. Depois repita com a M4.',
      'Spray de AK-47 na parede, só os 10 primeiros tiros. Depois repita com a M4.',
      'AK-47 spray on a wall, first 10 bullets only. Then repeat with the M4.',
      'Spray de AK-47 en la pared, solo las primeras 10 balas. Luego repite con la M4.',
      'Spray à l’AK-47 sur un mur, 10 premières balles seulement. Puis recommencez avec la M4.',
    ],
    [
      'Deathmatch só com rajadas de 2 a 4 tiros. Pare de andar antes de cada rajada.',
      'Deathmatch só com rajadas de 2 a 4 tiros. Pare de andar antes de cada rajada.',
      'Deathmatch using only 2–4 bullet bursts. Stop moving before every burst.',
      'Deathmatch solo con ráfagas de 2 a 4 balas. Deja de moverte antes de cada ráfaga.',
      'Deathmatch uniquement en rafales de 2 à 4 balles. Arrêtez-vous avant chaque rafale.',
    ],
    [
      'Aberturas de ângulo em {map}: escolha 5 cantos e abra um pedaço por vez, sem se expor a dois ao mesmo tempo.',
      'Aberturas de ângulo em {map}: escolha 5 cantos e abra um pouco de cada vez, sem se expor a dois ao mesmo tempo.',
      'Angle clearing on {map}: pick 5 corners and clear them slice by slice, never exposed to two at once.',
      'Limpieza de ángulos en {map}: elige 5 esquinas y ábrelas poco a poco, sin exponerte a dos a la vez.',
      'Prise d’angles sur {map} : choisissez 5 coins et ouvrez-les petit à petit, sans vous exposer à deux à la fois.',
    ],
    [
      'Troca de alvo no Aim Botz: dois bots por vez, cabeça de um e cabeça do outro.',
      'Troca de alvo no Aim Botz: dois bots de cada vez, cabeça de um e cabeça do outro.',
      'Target switching on Aim Botz: two bots at a time, head to head.',
      'Cambio de objetivo en Aim Botz: dos bots a la vez, de cabeza a cabeza.',
      'Changement de cible sur Aim Botz : deux bots à la fois, d’une tête à l’autre.',
    ],
  ],
  util: [
    [
      'Aprenda uma smoke nova em {map}. Só conta quando acertar 10 seguidas.',
      'Aprenda uma smoke nova em {map}. Só conta quando acertar 10 seguidas.',
      'Learn one new smoke on {map}. It only counts once you land 10 in a row.',
      'Aprende una smoke nueva en {map}. Solo cuenta cuando aciertes 10 seguidas.',
      'Apprenez une nouvelle smoke sur {map}. Elle compte seulement après 10 réussites d’affilée.',
    ],
    [
      'Revise de memória as smokes que já aprendeu em {map}. Errou uma? Repita 5 vezes.',
      'Reveja de memória as smokes que já aprendeu em {map}. Falhou uma? Repita 5 vezes.',
      'Throw every smoke you already know on {map} from memory. Missed one? Repeat it 5 times.',
      'Repasa de memoria las smokes que ya sabes en {map}. ¿Fallaste una? Repítela 5 veces.',
      'Refaites de mémoire les smokes déjà apprises sur {map}. Une ratée ? Répétez-la 5 fois.',
    ],
    [
      'Flash para o time em {map}: treine 2 flashes que estouram antes de alguém entrar, sem cegar você.',
      'Flash para a equipa em {map}: treine 2 flashes que rebentam antes de alguém entrar, sem o cegar a si.',
      'Team flashes on {map}: practice 2 flashes that pop before a teammate enters, without blinding you.',
      'Flash para el equipo en {map}: practica 2 flashes que exploten antes de que alguien entre, sin cegarte.',
      'Flashs pour l’équipe sur {map} : travaillez 2 flashs qui explosent avant une entrée, sans vous aveugler.',
    ],
    [
      'Molotov e HE em {map}: escolha 2 posições onde sempre tem alguém e tire o inimigo de lá.',
      'Molotov e HE em {map}: escolha 2 posições onde há sempre alguém e tire o inimigo de lá.',
      'Molotov and HE on {map}: pick 2 spots where someone always hides and force them out.',
      'Molotov y HE en {map}: elige 2 posiciones donde siempre hay alguien y sácalo de ahí.',
      'Molotov et HE sur {map} : choisissez 2 positions toujours occupées et délogez l’adversaire.',
    ],
    [
      'Sequência completa em {map}: smoke, flash e entrada no mesmo bomb, sem pausa. Repita até sair natural.',
      'Sequência completa em {map}: smoke, flash e entrada no mesmo bomb, sem pausa. Repita até sair natural.',
      'Full sequence on {map}: smoke, flash and entry on one site, no pauses. Repeat until it feels natural.',
      'Secuencia completa en {map}: smoke, flash y entrada al mismo bomb, sin pausa. Repite hasta que salga natural.',
      'Séquence complète sur {map} : smoke, flash et entrée sur un même site, sans pause. Répétez jusqu’à l’automatisme.',
    ],
  ],
  dec: [
    [
      'Reveja 5 mortes suas numa demo. Para cada uma, escreva o que você sabia antes de morrer.',
      'Reveja 5 mortes suas numa demo. Para cada uma, escreva o que sabia antes de morrer.',
      'Rewatch 5 of your deaths in a demo. For each one, write what you knew before dying.',
      'Mira 5 de tus muertes en una demo. En cada una, escribe qué sabías antes de morir.',
      'Revoyez 5 de vos morts dans une démo. Pour chacune, notez ce que vous saviez avant de mourir.',
    ],
    [
      'Assista a 3 rounds de um profissional na sua posição em {map}. Pause antes de cada decisão e tente adivinhar.',
      'Veja 3 rondas de um profissional na sua posição em {map}. Pare antes de cada decisão e tente adivinhar.',
      'Watch 3 rounds of a pro playing your position on {map}. Pause before each decision and guess it.',
      'Mira 3 rondas de un profesional en tu posición en {map}. Pausa antes de cada decisión e intenta adivinarla.',
      'Regardez 3 rounds d’un pro à votre poste sur {map}. Mettez en pause avant chaque décision et devinez-la.',
    ],
    [
      'Economia: reveja as compras de uma derrota e marque os rounds em que o time comprou dividido.',
      'Economia: reveja as compras de uma derrota e marque as rondas em que a equipa comprou dividida.',
      'Economy: go over the buys in a loss and mark the rounds where your team bought out of sync.',
      'Economía: revisa las compras de una derrota y marca las rondas en que el equipo compró por separado.',
      'Économie : revoyez les achats d’une défaite et notez les rounds où l’équipe a acheté en décalage.',
    ],
    [
      'Ande por {map} sozinho dizendo em voz alta o nome de cada posição.',
      'Ande por {map} sozinho a dizer em voz alta o nome de cada posição.',
      'Walk around {map} alone, saying the name of every position out loud.',
      'Recorre {map} solo diciendo en voz alta el nombre de cada posición.',
      'Parcourez {map} seul en disant à voix haute le nom de chaque position.',
    ],
    [
      'Reveja 3 retakes perdidos. Você esperou o time ou entrou sozinho? Anote o que faria agora.',
      'Reveja 3 retakes perdidos. Esperou pela equipa ou entrou sozinho? Anote o que faria agora.',
      'Rewatch 3 lost retakes. Did you wait for your team or go in alone? Write what you would do now.',
      'Mira 3 retakes perdidos. ¿Esperaste al equipo o entraste solo? Anota qué harías ahora.',
      'Revoyez 3 retakes perdus. Avez-vous attendu l’équipe ou êtes-vous entré seul ? Notez ce que vous feriez.',
    ],
  ],
};

const FIXED = {
  first: [
    'Envie uma partida recente ao CS2 INSIGHTS e anote os 2 erros que mais aparecem. Eles são o seu ponto de partida.',
    'Envie uma partida recente ao CS2 INSIGHTS e anote os 2 erros que mais aparecem. São o seu ponto de partida.',
    'Upload a recent match to CS2 INSIGHTS and note the 2 mistakes that show up most. They are your baseline.',
    'Sube una partida reciente a CS2 INSIGHTS y anota los 2 errores que más aparecen. Son tu punto de partida.',
    'Envoyez un match récent à CS2 INSIGHTS et notez les 2 erreurs les plus fréquentes. C’est votre point de départ.',
  ],
  last: [
    'Envie uma partida nova ao CS2 INSIGHTS e compare com a do dia 1. Os mesmos 2 erros ainda aparecem?',
    'Envie uma partida nova ao CS2 INSIGHTS e compare com a do dia 1. Os mesmos 2 erros ainda aparecem?',
    'Upload a new match to CS2 INSIGHTS and compare it with day 1. Do the same 2 mistakes still show up?',
    'Sube una partida nueva a CS2 INSIGHTS y compárala con la del día 1. ¿Siguen apareciendo los mismos 2 errores?',
    'Envoyez un nouveau match à CS2 INSIGHTS et comparez-le au jour 1. Les 2 mêmes erreurs sont-elles encore là ?',
  ],
  match: [
    'Jogue uma partida pensando só no que treinou nesta semana. O placar não importa hoje.',
    'Jogue uma partida a pensar só no que treinou nesta semana. O resultado não importa hoje.',
    'Play one match thinking only about what you trained this week. The score does not matter today.',
    'Juega una partida pensando solo en lo que entrenaste esta semana. Hoy el marcador no importa.',
    'Jouez un match en pensant uniquement à ce que vous avez travaillé cette semaine. Le score ne compte pas.',
  ],
  review: [
    'Escreva uma frase: o que melhorou hoje e o que repetir amanhã.',
    'Escreva uma frase: o que melhorou hoje e o que repetir amanhã.',
    'Write one sentence: what got better today and what to repeat tomorrow.',
    'Escribe una frase: qué mejoró hoy y qué repetir mañana.',
    'Écrivez une phrase : ce qui a progressé aujourd’hui et ce qu’il faut refaire demain.',
  ],
  maps: [
    'Mapas gratuitos usados no plano, na Oficina da Steam:',
    'Mapas gratuitos usados no plano, na Oficina da Steam:',
    'Free maps used in the plan, on the Steam Workshop:',
    'Mapas gratuitos usados en el plan, en Steam Workshop:',
    'Cartes gratuites utilisées dans le plan, sur le Steam Workshop :',
  ],
} satisfies Record<string, T5>;

export const PLAN_TEXTS: T5[] = [
  ...Object.values(UI),
  ...WARM,
  ...Object.values(DRILLS).flat(),
  ...Object.values(FIXED),
];

export function planBody(l: Locale): string {
  const t = (x: T5) => e(pick(x, l));
  const all = (xs: T5[]) => xs.map((x) => pick(x, l));
  const data = {
    ui: texts(UI, l),
    warm: all(WARM),
    drills: { aim: all(DRILLS.aim), util: all(DRILLS.util), dec: all(DRILLS.dec) },
    fixed: texts(FIXED, l),
  };
  const link = (href: string, name: string) =>
    `<a href="${href}" target="_blank" rel="noopener">${name}</a>`;
  return tool(
    'plan',
    data,
    l,
    `<form class="setup" data-setup>
<div class="intro"><h2>${t(UI.setup)}</h2><p>${t(UI.lead)}</p></div>
${tiles(
  'min',
  pick(UI.time, l),
  ['15', '30', '60'].map((m) => ({ value: m, label: m, hint: 'min' })),
  '30',
  'big-num',
)}
${tiles(
  'focus',
  pick(UI.focus, l),
  (
    [
      ['all', UI.balanced],
      ['aim', UI.aim],
      ['util', UI.util],
      ['dec', UI.dec],
    ] as const
  ).map(([value, x]) => ({ value, label: pick(x, l) })),
  'all',
)}
${tiles(
  'map',
  pick(UI.map, l),
  MAPS.map((m) => ({ value: m, label: m })),
  'Mirage',
  'small',
)}
<button class="btn btn-lg" type="submit">${t(UI.create)}</button>
</form>
<div class="train" data-plan hidden>
  <section class="stage">
    <p class="stage-day"><strong data-day></strong><span data-tag></span></p>
    ${ring('<span class="ring-big" data-clock role="timer"></span><span class="ring-sub" data-block-name></span>', 'ring-xl')}
    <p class="stage-text" data-block-text></p>
    <div class="row center"><button class="btn btn-lg" type="button" data-go></button><button class="btn ghost btn-lg" type="button" data-next>${t(UI.next)}</button></div>
  </section>
  <aside class="rail">
    <section><h3>${t(UI.blocks)}</h3><ol class="steps" data-blocks></ol><button class="btn ghost wide" type="button" data-done></button></section>
    <section><h3 data-progress></h3><div class="bar" data-bar><i></i></div><div class="days" data-days></div>
    <p class="finished" data-finished hidden>${t(UI.finished)}</p>
    <button class="link" type="button" data-again>${t(UI.restart)}</button></section>
  </aside>
</div>
<p class="saved">${t(FIXED.maps)} ${link('https://steamcommunity.com/sharedfiles/filedetails/?id=3070715607', 'Yprac')} · ${link('https://steamcommunity.com/workshop/browse/?appid=730&amp;searchtext=aim+botz', 'Aim Botz')}</p>`,
  );
}
