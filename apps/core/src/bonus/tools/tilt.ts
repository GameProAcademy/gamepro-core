/** Kit anti-tilt: checklist antes da fila, regra de parada e diário de partidas. Nada sai do navegador. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { card, checks, field, select, texts, tool } from './shared.js';

const UI = {
  pre: [
    '1. Antes da fila',
    '1. Antes da fila',
    '1. Before you queue',
    '1. Antes de la cola',
    '1. Avant la file',
  ],
  go: [
    'Tudo certo. Pode entrar na fila.',
    'Tudo certo. Pode entrar na fila.',
    'All set. Go ahead and queue.',
    'Todo listo. Puedes entrar a la cola.',
    'Tout est bon. Lancez la recherche.',
  ],
  almost: [
    'Quase lá. Resolva o que falta ou jogue um deathmatch antes.',
    'Quase lá. Resolva o que falta ou jogue um deathmatch antes.',
    'Almost there. Fix what is missing or play a deathmatch first.',
    'Casi. Resuelve lo que falta o juega un deathmatch antes.',
    'Presque. Réglez ce qui manque ou faites un deathmatch d’abord.',
  ],
  wait: [
    'Hoje talvez seja melhor treinar sem valer ponto.',
    'Hoje talvez seja melhor treinar sem contar para a classificação.',
    'Maybe today is better for practice with nothing at stake.',
    'Quizá hoy sea mejor practicar sin puntos en juego.',
    'Aujourd’hui, mieux vaut peut-être s’entraîner sans enjeu.',
  ],
  reset: [
    'Limpar checklist',
    'Limpar lista',
    'Clear checklist',
    'Limpiar lista',
    'Vider la checklist',
  ],
  rule: [
    '2. Sua regra de parada',
    '2. A sua regra de paragem',
    '2. Your stop rule',
    '2. Tu regla para parar',
    '2. Votre règle d’arrêt',
  ],
  ruleWhy: [
    'Decida agora, com a cabeça fria. Depois de duas derrotas é mais difícil decidir bem.',
    'Decida agora, com a cabeça fria. Depois de duas derrotas é mais difícil decidir bem.',
    'Decide now, while you are calm. After two losses it is harder to decide well.',
    'Decide ahora, con la cabeza fría. Después de dos derrotas cuesta más decidir bien.',
    'Décidez maintenant, à froid. Après deux défaites, il est plus difficile de bien décider.',
  ],
  maxLoss: [
    'Parar após derrotas seguidas',
    'Parar após derrotas seguidas',
    'Stop after losses in a row',
    'Parar tras derrotas seguidas',
    'Arrêt après défaites de suite',
  ],
  maxGames: [
    'Máximo de partidas por dia',
    'Máximo de partidas por dia',
    'Maximum matches per day',
    'Máximo de partidas por día',
    'Maximum de matchs par jour',
  ],
  log: [
    '3. Registrar partida',
    '3. Registar partida',
    '3. Log a match',
    '3. Registrar partida',
    '3. Noter un match',
  ],
  mood: [
    'Como você começou a partida?',
    'Como começou a partida?',
    'How did you feel going in?',
    '¿Cómo empezaste la partida?',
    'Dans quel état avez-vous commencé ?',
  ],
  calm: ['Tranquilo', 'Tranquilo', 'Calm', 'Tranquilo', 'Calme'],
  normal: ['Normal', 'Normal', 'Normal', 'Normal', 'Normal'],
  angry: ['Irritado', 'Irritado', 'On edge', 'Irritado', 'Énervé'],
  learn: [
    'Uma coisa para a próxima',
    'Uma coisa para a próxima',
    'One thing for next time',
    'Una cosa para la próxima',
    'Une chose pour la prochaine fois',
  ],
  win: ['Vitória', 'Vitória', 'Win', 'Victoria', 'Victoire'],
  loss: ['Derrota', 'Derrota', 'Loss', 'Derrota', 'Défaite'],
  draw: ['Empate', 'Empate', 'Draw', 'Empate', 'Nul'],
  today: [
    'Hoje: {g} partidas, {l} derrotas seguidas.',
    'Hoje: {g} partidas, {l} derrotas seguidas.',
    'Today: {g} matches, {l} losses in a row.',
    'Hoy: {g} partidas, {l} derrotas seguidas.',
    'Aujourd’hui : {g} matchs, {l} défaites de suite.',
  ],
  stop: [
    'Você chegou ao limite que escolheu. Pare por aqui: a fila continua lá amanhã.',
    'Chegou ao limite que escolheu. Pare por aqui: a fila continua lá amanhã.',
    'You hit the limit you set. Stop here: the queue will still be there tomorrow.',
    'Llegaste al límite que elegiste. Para aquí: la cola seguirá ahí mañana.',
    'Vous avez atteint votre limite. Arrêtez-vous ici : la file sera encore là demain.',
  ],
  break: [
    'Pausa de 10 minutos',
    'Pausa de 10 minutos',
    '10-minute break',
    'Pausa de 10 minutos',
    'Pause de 10 minutes',
  ],
  breakDone: [
    'Pausa concluída.',
    'Pausa concluída.',
    'Break over.',
    'Pausa terminada.',
    'Pause terminée.',
  ],
  history: [
    '4. Seu diário',
    '4. O seu diário',
    '4. Your journal',
    '4. Tu diario',
    '4. Votre journal',
  ],
  empty: [
    'Registre a primeira partida para ver o seu histórico.',
    'Registe a primeira partida para ver o seu histórico.',
    'Log your first match to see your history.',
    'Registra tu primera partida para ver tu historial.',
    'Notez votre premier match pour voir votre historique.',
  ],
  rate: [
    '{w}% de vitórias em {n} partidas',
    '{w}% de vitórias em {n} partidas',
    '{w}% wins over {n} matches',
    '{w}% de victorias en {n} partidas',
    '{w} % de victoires sur {n} matchs',
  ],
  few: [
    'Com 5 partidas ou mais em cada humor, a comparação começa a fazer sentido.',
    'Com 5 partidas ou mais em cada humor, a comparação começa a fazer sentido.',
    'The comparison starts to mean something at 5 or more matches per mood.',
    'La comparación empieza a tener sentido con 5 partidas o más por estado de ánimo.',
    'La comparaison devient parlante à partir de 5 matchs par humeur.',
  ],
  erase: [
    'Apagar o diário',
    'Apagar o diário',
    'Erase journal',
    'Borrar el diario',
    'Effacer le journal',
  ],
  sure: [
    'Apagar todas as partidas registradas?',
    'Apagar todas as partidas registadas?',
    'Erase every logged match?',
    '¿Borrar todas las partidas registradas?',
    'Effacer tous les matchs notés ?',
  ],
  remove: ['Remover', 'Remover', 'Remove', 'Eliminar', 'Supprimer'],
} satisfies Record<string, T5>;

const PRE: T5[] = [
  [
    'Dormi o suficiente.',
    'Dormi o suficiente.',
    'I slept enough.',
    'Dormí lo suficiente.',
    'J’ai assez dormi.',
  ],
  [
    'Tenho tempo para terminar a partida sem pressa.',
    'Tenho tempo para terminar a partida sem pressa.',
    'I have time to finish the match without rushing.',
    'Tengo tiempo para terminar la partida sin prisa.',
    'J’ai le temps de finir le match sans me presser.',
  ],
  [
    'Já aqueci a mira.',
    'Já aqueci a mira.',
    'I warmed up my aim.',
    'Ya calenté la puntería.',
    'J’ai échauffé ma visée.',
  ],
  [
    'Não estou tentando recuperar pontos de uma derrota.',
    'Não estou a tentar recuperar pontos de uma derrota.',
    'I am not trying to win back points from a loss.',
    'No estoy intentando recuperar puntos de una derrota.',
    'Je ne cherche pas à récupérer des points perdus.',
  ],
  [
    'Sei qual é o meu único objetivo nesta partida.',
    'Sei qual é o meu único objetivo nesta partida.',
    'I know my one goal for this match.',
    'Sé cuál es mi único objetivo en esta partida.',
    'Je connais mon objectif unique pour ce match.',
  ],
];
export const TILT_TEXTS: T5[] = [...Object.values(UI), ...PRE];

export function tiltBody(l: Locale): string {
  const t = (x: T5) => e(pick(x, l));
  const range = (from: number, to: number): [string, string][] =>
    Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), String(from + i)]);
  const moods: [string, T5][] = [
    ['calm', UI.calm],
    ['normal', UI.normal],
    ['angry', UI.angry],
  ];
  return tool(
    'tilt',
    { ui: texts(UI, l), locale: l },
    l,
    [
      card(
        pick(UI.pre, l),
        `${checks(
          'pre',
          PRE.map((x) => pick(x, l)),
        )}<p class="bt-verdict" data-verdict aria-live="polite"></p><button class="btn btn-ghost" type="button" data-pre-reset>${t(UI.reset)}</button>`,
      ),
      card(
        pick(UI.rule, l),
        `<p>${t(UI.ruleWhy)}</p><div class="bt-row">${field('bt-loss', pick(UI.maxLoss, l), select('bt-loss', range(1, 5), '2'))}${field('bt-games', pick(UI.maxGames, l), select('bt-games', range(1, 10), '4'))}</div><p data-today aria-live="polite"></p><div class="bt-stop" data-stop hidden><strong>${t(UI.stop)}</strong><button class="btn" type="button" data-break>${t(UI.break)}</button><span class="bt-big" data-break-out></span></div>`,
      ),
      card(
        pick(UI.log, l),
        `${field(
          'bt-mood',
          pick(UI.mood, l),
          select(
            'bt-mood',
            moods.map(([v, x]) => [v, pick(x, l)]),
            'normal',
          ),
        )}${field('bt-learn', pick(UI.learn, l), '<input id="bt-learn" maxlength="140" autocomplete="off">')}<div class="bt-actions"><button class="btn" type="button" data-log="win">${t(UI.win)}</button><button class="btn btn-ghost" type="button" data-log="loss">${t(UI.loss)}</button><button class="btn btn-ghost" type="button" data-log="draw">${t(UI.draw)}</button></div>`,
      ),
      card(pick(UI.history, l), '<div data-history></div>'),
    ].join('\n'),
  );
}
