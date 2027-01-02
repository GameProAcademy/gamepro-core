/** Kit anti-tilt: checklist antes da fila, regra de parada e diário de partidas. Nada sai do navegador. */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { checks, panel, ring, tabs, texts, tiles, tool } from './shared.js';

const UI = {
  pre: ['Antes da fila', 'Antes da fila', 'Before you queue', 'Antes de la cola', 'Avant la file'],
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
    'Sua regra de parada',
    'A sua regra de paragem',
    'Your stop rule',
    'Tu regla para parar',
    'Votre règle d’arrêt',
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
    'Registrar partida',
    'Registar partida',
    'Log a match',
    'Registrar partida',
    'Noter un match',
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
  session: ['Sessão', 'Sessão', 'Session', 'Sesión', 'Session'],
  journal: ['Diário', 'Diário', 'Journal', 'Diario', 'Journal'],
  games: ['partidas hoje', 'partidas hoje', 'matches today', 'partidas hoy', 'matchs aujourd’hui'],
  streak: [
    'derrotas seguidas',
    'derrotas seguidas',
    'losses in a row',
    'derrotas seguidas',
    'défaites de suite',
  ],
  logged: [
    'Partida registrada',
    'Partida registada',
    'Match logged',
    'Partida registrada',
    'Match noté',
  ],
  close: ['Fechar', 'Fechar', 'Close', 'Cerrar', 'Fermer'],
  last: [
    'Últimas partidas',
    'Últimas partidas',
    'Latest matches',
    'Últimas partidas',
    'Derniers matchs',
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
  history: ['Seu diário', 'O seu diário', 'Your journal', 'Tu diario', 'Votre journal'],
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
  const stepper = (id: string, label: T5, value: number, max: number) =>
    `<div class="stepper"><span id="${id}-l">${t(label)}</span><div role="group" aria-labelledby="${id}-l"><button type="button" data-step="-1" data-for="${id}" aria-label="−">−</button><output id="${id}" data-max="${max}">${value}</output><button type="button" data-step="1" data-for="${id}" aria-label="+">+</button></div></div>`;
  return tool(
    'tilt',
    { ui: texts(UI, l), locale: l },
    l,
    `${tabs([
      ['pre', pick(UI.pre, l)],
      ['session', pick(UI.session, l)],
      ['journal', pick(UI.journal, l)],
    ])}
<div class="panels">
${panel(
  'pre',
  pick(UI.pre, l),
  `<div class="ready">${checks(
    'pre',
    PRE.map((x) => pick(x, l)),
  )}<div class="ready-side">${ring('<span class="ring-big" data-ready></span>')}<p class="verdict" data-verdict aria-live="polite"></p><button class="link" type="button" data-pre-reset>${t(UI.reset)}</button></div></div>`,
  true,
)}
${panel(
  'session',
  pick(UI.session, l),
  `<div class="grid2 readouts" aria-live="polite"><p class="readout"><strong data-games></strong><span>${t(UI.games)}</span></p><p class="readout" data-streak-box><strong data-streak></strong><span>${t(UI.streak)}</span></p></div>
<section class="log-form"><h3>${t(UI.log)}</h3>
${tiles(
  'mood',
  pick(UI.mood, l),
  [
    { value: 'calm', label: pick(UI.calm, l) },
    { value: 'normal', label: pick(UI.normal, l) },
    { value: 'angry', label: pick(UI.angry, l) },
  ],
  'normal',
  'small',
)}
<label class="num"><span>${t(UI.learn)}</span><input id="bt-learn" maxlength="140" autocomplete="off"></label>
<div class="results"><button type="button" class="is-win" data-log="win">${t(UI.win)}</button><button type="button" class="is-loss" data-log="loss">${t(UI.loss)}</button><button type="button" data-log="draw">${t(UI.draw)}</button></div></section>
<section class="rule"><h3>${t(UI.rule)}</h3><p class="note">${t(UI.ruleWhy)}</p>${stepper('bt-loss', UI.maxLoss, 2, 5)}${stepper('bt-games', UI.maxGames, 4, 10)}</section>`,
)}
${panel('journal', pick(UI.history, l), '<div data-history></div>')}
</div>
<dialog class="stop" data-stop aria-label="${t(UI.rule)}"><div>${ring('<span class="ring-big" data-break-out>10:00</span>', 'ring-xl')}<h2>${t(UI.stop)}</h2><div class="row center"><button class="btn btn-lg" type="button" data-break>${t(UI.break)}</button><button class="btn ghost btn-lg" type="button" data-close>${t(UI.close)}</button></div></div></dialog>`,
  );
}
