/**
 * Diagnóstico de conexão (dono, 02/01/2027): três testes de 30 segundos no navegador separam Wi-Fi, provedor, casa cheia e
 * distância do servidor. Mede a estabilidade da internet, não o ping dentro do CS2; a tela diz isso.
 */
import type { Locale } from '../../identity/users.js';
import { escapeHtml as e } from '../../interaction/html.js';
import { pick, type T5 } from '../t5.js';
import { checks, panel, ring, tabs, texts, tiles, tool } from './shared.js';

/**
 * Domínio nosso servido pela Cloudflare: /cdn-cgi/trace responde do ponto de rede mais próximo da pessoa, sem chegar a
 * nenhum servidor nosso. Se não responder, o teste usa o /health do próprio GamePro ID.
 */
export const EDGE_ORIGIN = 'https://gamepro.gg';
const EDGE = `${EDGE_ORIGIN}/cdn-cgi/trace`;

const UI = {
  test: ['Testar', 'Testar', 'Test', 'Probar', 'Tester'],
  diag: ['Diagnóstico', 'Diagnóstico', 'Diagnosis', 'Diagnóstico', 'Diagnostic'],
  game: ['No CS2', 'No CS2', 'In CS2', 'En CS2', 'Dans CS2'],
  isp: ['Provedor', 'Operadora', 'Provider', 'Proveedor', 'Fournisseur'],
  link: [
    'Como o seu PC está ligado à internet?',
    'Como está o seu PC ligado à internet?',
    'How is your PC connected?',
    '¿Cómo está conectado tu PC a internet?',
    'Comment votre PC est-il connecté ?',
  ],
  wifi: ['Wi-Fi', 'Wi-Fi', 'Wi-Fi', 'Wi-Fi', 'Wi-Fi'],
  cable: ['Cabo', 'Cabo', 'Cable', 'Cable', 'Câble'],
  nameAlone: [
    'Só você na rede',
    'Só você na rede',
    'Just you online',
    'Solo tú en la red',
    'Vous seul sur le réseau',
  ],
  nameCable: ['No cabo', 'Por cabo', 'On cable', 'Por cable', 'En câble'],
  nameBusy: [
    'Com a casa usando',
    'Com a casa a usar',
    'With the house online',
    'Con la casa conectada',
    'Avec toute la maison',
  ],
  howAlone: [
    'Pause downloads e vídeos em todos os aparelhos. Meça do mesmo lugar em que você joga.',
    'Pause transferências e vídeos em todos os aparelhos. Meça do mesmo sítio onde joga.',
    'Pause downloads and videos on every device. Measure from the spot where you play.',
    'Pausa descargas y videos en todos los dispositivos. Mide desde el lugar donde juegas.',
    'Mettez en pause téléchargements et vidéos sur tous les appareils. Mesurez là où vous jouez.',
  ],
  howCable: [
    'Ligue o PC ao roteador com um cabo de rede e desligue o Wi-Fi do PC. Sem cabo? Repita o teste ao lado do roteador.',
    'Ligue o PC ao router com um cabo de rede e desligue o Wi-Fi do PC. Sem cabo? Repita o teste ao lado do router.',
    'Plug the PC into the router with a network cable and turn off its Wi-Fi. No cable? Run the test right next to the router.',
    'Conecta el PC al router con un cable de red y apaga su Wi-Fi. ¿Sin cable? Repite la prueba al lado del router.',
    'Reliez le PC à la box avec un câble réseau et coupez son Wi-Fi. Pas de câble ? Refaites le test juste à côté de la box.',
  ],
  howBusy: [
    'Volte à ligação com que você joga. Abra um vídeo em alta qualidade em outro aparelho, ou um download, e meça enquanto ele roda.',
    'Volte à ligação com que joga. Abra um vídeo em alta qualidade noutro aparelho, ou uma transferência, e meça enquanto decorre.',
    'Go back to the connection you play on. Start a high-quality video on another device, or a download, and measure while it runs.',
    'Vuelve a la conexión con la que juegas. Abre un video en alta calidad en otro dispositivo, o una descarga, y mide mientras funciona.',
    'Revenez à la connexion avec laquelle vous jouez. Lancez une vidéo en haute qualité sur un autre appareil, ou un téléchargement, et mesurez pendant ce temps.',
  ],
  start: [
    'Medir por 30 segundos',
    'Medir durante 30 segundos',
    'Measure for 30 seconds',
    'Medir durante 30 segundos',
    'Mesurer pendant 30 secondes',
  ],
  stop: ['Parar', 'Parar', 'Stop', 'Parar', 'Arrêter'],
  again: ['Medir de novo', 'Medir de novo', 'Measure again', 'Medir otra vez', 'Mesurer encore'],
  next: ['Próximo teste', 'Próximo teste', 'Next test', 'Siguiente prueba', 'Test suivant'],
  see: [
    'Ver diagnóstico',
    'Ver diagnóstico',
    'See diagnosis',
    'Ver diagnóstico',
    'Voir le diagnostic',
  ],
  running: [
    'Medindo. Deixe esta aba aberta na tela.',
    'A medir. Deixe este separador aberto no ecrã.',
    'Measuring. Keep this tab open on screen.',
    'Midiendo. Deja esta pestaña abierta en pantalla.',
    'Mesure en cours. Gardez cet onglet affiché.',
  ],
  hidden: [
    'O teste parou porque a aba saiu da tela. Comece de novo.',
    'O teste parou porque o separador saiu do ecrã. Comece de novo.',
    'The test stopped because the tab left the screen. Start again.',
    'La prueba se detuvo porque la pestaña salió de la pantalla. Empieza de nuevo.',
    'Le test s’est arrêté car l’onglet n’était plus affiché. Recommencez.',
  ],
  failed: [
    'Não deu para medir: a maioria das respostas não voltou. Confira se a internet está ligada e tente de novo.',
    'Não foi possível medir: a maioria das respostas não voltou. Veja se a internet está ligada e tente de novo.',
    'Could not measure: most replies never came back. Check that you are online and try again.',
    'No se pudo medir: la mayoría de las respuestas no volvió. Revisa que tengas internet e inténtalo de nuevo.',
    'Mesure impossible : la plupart des réponses ne sont pas revenues. Vérifiez votre connexion et réessayez.',
  ],
  sec: ['segundos', 'segundos', 'seconds', 'segundos', 'secondes'],
  todo: ['a fazer', 'por fazer', 'to do', 'pendiente', 'à faire'],
  l0: ['Estável', 'Estável', 'Stable', 'Estable', 'Stable'],
  l1: ['Oscila', 'Oscila', 'Uneven', 'Oscila', 'Irrégulière'],
  l2: ['Instável', 'Instável', 'Unstable', 'Inestable', 'Instable'],
  ms: ['Resposta', 'Resposta', 'Response', 'Respuesta', 'Réponse'],
  jit: ['Oscilação', 'Oscilação', 'Jitter', 'Oscilación', 'Variation'],
  drops: ['Travadas', 'Quebras', 'Freezes', 'Cortes', 'Blocages'],
  legend: [
    'Resposta é o tempo de ida e volta até a rede mais próxima. Oscilação é quanto esse tempo varia. Travada é um atraso repentino, que no jogo vira um pulo na tela.',
    'Resposta é o tempo de ida e volta até à rede mais próxima. Oscilação é quanto esse tempo varia. Quebra é um atraso repentino, que no jogo se vê como um salto no ecrã.',
    'Response is the round trip to the nearest network point. Jitter is how much that time varies. A freeze is a sudden delay, which shows up in game as a skip.',
    'Respuesta es el tiempo de ida y vuelta hasta la red más cercana. Oscilación es cuánto varía ese tiempo. Un corte es un retraso repentino, que en el juego se ve como un salto.',
    'La réponse est le temps aller-retour jusqu’au réseau le plus proche. La variation indique combien ce temps change. Un blocage est un retard soudain, visible en jeu comme une saccade.',
  ],
  limits: [
    'O teste mede a sua internet pelo navegador, não o ping dentro do CS2. As faixas estável, oscila e instável são uma referência nossa.',
    'O teste mede a sua internet pelo navegador, não o ping dentro do CS2. As faixas estável, oscila e instável são uma referência nossa.',
    'The test measures your internet through the browser, not your ping inside CS2. The stable, uneven and unstable bands are our own reference.',
    'La prueba mide tu internet desde el navegador, no el ping dentro de CS2. Los niveles estable, oscila e inestable son una referencia nuestra.',
    'Le test mesure votre connexion depuis le navigateur, pas le ping dans CS2. Les niveaux stable, irrégulière et instable sont nos propres repères.',
  ],
  before: ['Antes', 'Antes', 'Before', 'Antes', 'Avant'],
  ping: [
    'Ping que aparece no CS2, em ms (opcional)',
    'Ping que aparece no CS2, em ms (opcional)',
    'Ping shown in CS2, in ms (optional)',
    'Ping que aparece en CS2, en ms (opcional)',
    'Ping affiché dans CS2, en ms (facultatif)',
  ],
  pingHint: [
    'Segure Tab durante uma partida para ver. Com ele, dá para saber se o problema é a distância do servidor.',
    'Mantenha Tab premido durante uma partida para ver. Com ele, dá para saber se o problema é a distância do servidor.',
    'Hold Tab during a match to see it. It tells us whether the server is simply far away.',
    'Mantén Tab durante una partida para verlo. Con él se sabe si el problema es la distancia al servidor.',
    'Maintenez Tab pendant un match pour le voir. Il permet de savoir si le serveur est trop loin.',
  ],
  noDiag: [
    'Faça o primeiro teste para ver o diagnóstico.',
    'Faça o primeiro teste para ver o diagnóstico.',
    'Run the first test to see your diagnosis.',
    'Haz la primera prueba para ver el diagnóstico.',
    'Faites le premier test pour voir le diagnostic.',
  ],
  gameLead: [
    'Ajustes do próprio jogo que ajudam a enxergar e a reduzir o problema. O nome em inglês está entre parênteses.',
    'Definições do próprio jogo que ajudam a ver e a reduzir o problema. O nome em inglês está entre parênteses.',
    'Settings in the game itself that help you spot and reduce the problem.',
    'Ajustes del propio juego que ayudan a ver y a reducir el problema. El nombre en inglés está entre paréntesis.',
    'Des réglages du jeu qui aident à repérer et à réduire le problème. Le nom anglais est entre parenthèses.',
  ],
  ispLead: [
    'Mensagem pronta para o suporte, com as suas medidas. Confira e copie.',
    'Mensagem pronta para o apoio ao cliente, com as suas medidas. Confira e copie.',
    'A ready message for support, with your own numbers. Check it and copy it.',
    'Mensaje listo para el soporte, con tus medidas. Revísalo y cópialo.',
    'Un message prêt pour l’assistance, avec vos mesures. Vérifiez-le et copiez-le.',
  ],
  ispEmpty: [
    'Faça o teste no cabo primeiro. É ele que mostra ao provedor que o problema não está no seu Wi-Fi.',
    'Faça primeiro o teste por cabo. É ele que mostra à operadora que o problema não está no seu Wi-Fi.',
    'Run the cable test first. It shows your provider that the problem is not your Wi-Fi.',
    'Haz primero la prueba por cable. Es la que demuestra a tu proveedor que el problema no es tu Wi-Fi.',
    'Faites d’abord le test en câble. C’est lui qui prouve au fournisseur que le problème ne vient pas de votre Wi-Fi.',
  ],
  ispFine: [
    'No cabo, a sua linha mediu estável. Não há o que pedir ao provedor com base neste teste.',
    'Por cabo, a sua linha mediu estável. Não há o que pedir à operadora com base neste teste.',
    'On cable, your line measured stable. This test gives you nothing to claim from your provider.',
    'Por cable, tu línea midió estable. Con esta prueba no hay nada que reclamar al proveedor.',
    'En câble, votre ligne est stable. Ce test ne donne rien à signaler au fournisseur.',
  ],
  ispText: [
    'Olá. A minha internet está instável e atrapalha jogos online e chamadas.\n\nMedi em {date}, com o computador ligado por cabo ao roteador e sem outros aparelhos usando a rede, durante 30 segundos:\n- tempo de resposta: {ms} ms\n- oscilação: {jit} ms\n- atrasos repentinos: {drops}\n\nPeço que verifiquem o sinal da linha, a perda de pacotes e o equipamento. Se estiver tudo certo no sinal, peço uma visita técnica e o número do protocolo.',
    'Olá. A minha internet está instável e prejudica jogos online e chamadas.\n\nMedi em {date}, com o computador ligado por cabo ao router e sem outros aparelhos a usar a rede, durante 30 segundos:\n- tempo de resposta: {ms} ms\n- oscilação: {jit} ms\n- atrasos repentinos: {drops}\n\nPeço que verifiquem o sinal da linha, a perda de pacotes e o equipamento. Se o sinal estiver correto, peço uma visita técnica e o número do pedido.',
    'Hello. My internet connection is unstable and it affects online games and calls.\n\nI measured it on {date}, with the computer wired to the router and no other device using the network, for 30 seconds:\n- response time: {ms} ms\n- jitter: {jit} ms\n- sudden delays: {drops}\n\nPlease check the line signal, packet loss and the equipment. If the signal looks fine, please send a technician and give me a ticket number.',
    'Hola. Mi internet está inestable y afecta los juegos en línea y las llamadas.\n\nLo medí el {date}, con el computador conectado por cable al router y sin otros dispositivos usando la red, durante 30 segundos:\n- tiempo de respuesta: {ms} ms\n- oscilación: {jit} ms\n- retrasos repentinos: {drops}\n\nPido que revisen la señal de la línea, la pérdida de paquetes y el equipo. Si la señal está bien, pido una visita técnica y el número de reclamo.',
    'Bonjour. Ma connexion internet est instable et perturbe les jeux en ligne et les appels.\n\nJe l’ai mesurée le {date}, ordinateur relié à la box par câble et sans autre appareil sur le réseau, pendant 30 secondes :\n- temps de réponse : {ms} ms\n- variation : {jit} ms\n- retards soudains : {drops}\n\nMerci de vérifier le signal de la ligne, la perte de paquets et l’équipement. Si le signal est correct, je demande le passage d’un technicien et un numéro de dossier.',
  ],
  copy: [
    'Copiar mensagem',
    'Copiar mensagem',
    'Copy message',
    'Copiar mensaje',
    'Copier le message',
  ],
} satisfies Record<string, T5>;

/** O que cada achado significa e o que fazer, na ordem em que vale a pena tentar. */
const FINDINGS = {
  wifi: {
    title: [
      'O problema está no Wi-Fi',
      'O problema está no Wi-Fi',
      'Your Wi-Fi is the problem',
      'El problema está en el Wi-Fi',
      'Le problème vient du Wi-Fi',
    ],
    text: [
      'No cabo a sua internet melhora. O que falha é o trecho entre o PC e o roteador.',
      'Por cabo a sua internet melhora. O que falha é o troço entre o PC e o router.',
      'On cable your internet gets better. The weak spot is between the PC and the router.',
      'Por cable tu internet mejora. Lo que falla es el tramo entre el PC y el router.',
      'En câble, votre connexion s’améliore. Le point faible se situe entre le PC et la box.',
    ],
    fixes: [
      [
        'Jogue no cabo sempre que der. É o que mais resolve.',
        'Jogue por cabo sempre que puder. É o que mais resolve.',
        'Play on cable whenever you can. Nothing helps more.',
        'Juega por cable siempre que puedas. Es lo que más ayuda.',
        'Jouez en câble dès que possible. C’est le plus efficace.',
      ],
      [
        'Sem cabo, use a rede de 5 GHz e deixe o roteador à vista, longe de paredes grossas.',
        'Sem cabo, use a rede de 5 GHz e deixe o router à vista, longe de paredes grossas.',
        'No cable? Use the 5 GHz network and keep the router in sight, away from thick walls.',
        'Sin cable, usa la red de 5 GHz y deja el router a la vista, lejos de paredes gruesas.',
        'Sans câble, utilisez le réseau 5 GHz et gardez la box en vue, loin des murs épais.',
      ],
      [
        'Troque o canal do Wi-Fi nas configurações do roteador e meça de novo.',
        'Mude o canal do Wi-Fi nas definições do router e meça de novo.',
        'Change the Wi-Fi channel in the router settings and measure again.',
        'Cambia el canal del Wi-Fi en los ajustes del router y mide otra vez.',
        'Changez le canal Wi-Fi dans les réglages de la box, puis mesurez à nouveau.',
      ],
    ],
  },
  isp: {
    title: [
      'O problema continua no cabo',
      'O problema continua por cabo',
      'The problem remains on cable',
      'El problema sigue por cable',
      'Le problème persiste en câble',
    ],
    text: [
      'Mesmo sem Wi-Fi a ligação falha. A causa provável é o roteador ou a linha do provedor.',
      'Mesmo sem Wi-Fi a ligação falha. A causa provável é o router ou a linha da operadora.',
      'It struggles even without Wi-Fi. The likely cause is the router or your provider’s line.',
      'Falla incluso sin Wi-Fi. La causa probable es el router o la línea del proveedor.',
      'Elle faiblit même sans Wi-Fi. La cause probable est la box ou la ligne du fournisseur.',
    ],
    fixes: [
      [
        'Desligue o roteador da tomada por 30 segundos, ligue e meça de novo.',
        'Desligue o router da tomada durante 30 segundos, ligue e meça de novo.',
        'Unplug the router for 30 seconds, plug it back in and measure again.',
        'Desenchufa el router 30 segundos, enchúfalo y mide otra vez.',
        'Débranchez la box 30 secondes, rebranchez-la et mesurez à nouveau.',
      ],
      [
        'Troque o cabo de rede e teste outra porta do roteador.',
        'Troque o cabo de rede e teste outra porta do router.',
        'Try another network cable and another router port.',
        'Prueba otro cable de red y otro puerto del router.',
        'Essayez un autre câble réseau et un autre port de la box.',
      ],
      [
        'Repita em outro horário. Se só falha à noite, pode ser congestionamento na rede da região.',
        'Repita a outra hora. Se só falha à noite, pode ser congestionamento na rede da zona.',
        'Repeat at another time. If it only fails at night, the local network may be congested.',
        'Repite a otra hora. Si solo falla de noche, puede ser congestión en la red de tu zona.',
        'Recommencez à une autre heure. Si cela n’arrive que le soir, le réseau local est peut-être saturé.',
      ],
      [
        'Não melhorou? Envie ao suporte a mensagem pronta da aba “Provedor”.',
        'Não melhorou? Envie ao apoio a mensagem pronta do separador “Operadora”.',
        'No better? Send support the ready message from the “Provider” tab.',
        '¿No mejoró? Envía al soporte el mensaje listo de la pestaña “Proveedor”.',
        'Pas mieux ? Envoyez à l’assistance le message prêt de l’onglet « Fournisseur ».',
      ],
    ],
  },
  house: {
    title: [
      'A casa disputa a internet com o jogo',
      'A casa disputa a internet com o jogo',
      'The house is competing with your game',
      'La casa compite con el juego por internet',
      'La maison se dispute la connexion avec le jeu',
    ],
    text: [
      'Sozinho funciona melhor. Quando outro aparelho usa a rede, os dados do jogo esperam na fila.',
      'Sozinho funciona melhor. Quando outro aparelho usa a rede, os dados do jogo esperam na fila.',
      'It works better when you are alone. When another device uses the network, your game data waits in line.',
      'A solas funciona mejor. Cuando otro dispositivo usa la red, los datos del juego esperan en la fila.',
      'Seul, cela marche mieux. Quand un autre appareil utilise le réseau, les données du jeu attendent leur tour.',
    ],
    fixes: [
      [
        'Ligue no roteador a prioridade para o PC (procure por QoS ou SQM).',
        'Ative no router a prioridade para o PC (procure por QoS ou SQM).',
        'Turn on priority for your PC in the router (look for QoS or SQM).',
        'Activa en el router la prioridad para tu PC (busca QoS o SQM).',
        'Activez la priorité pour votre PC sur la box (cherchez QoS ou SQM).',
      ],
      [
        'Pause downloads, backups na nuvem e atualizações antes de jogar.',
        'Pause transferências, cópias na nuvem e atualizações antes de jogar.',
        'Pause downloads, cloud backups and updates before you play.',
        'Pausa descargas, copias en la nube y actualizaciones antes de jugar.',
        'Mettez en pause téléchargements, sauvegardes en ligne et mises à jour avant de jouer.',
      ],
      [
        'Se o roteador não tem essa opção, limite a velocidade dos downloads nos próprios programas.',
        'Se o router não tem essa opção, limite a velocidade das transferências nos próprios programas.',
        'If the router has no such option, cap download speed in the apps themselves.',
        'Si el router no tiene esa opción, limita la velocidad de descarga en los propios programas.',
        'Si la box n’offre pas cette option, limitez le débit de téléchargement dans les logiciels.',
      ],
    ],
  },
  far: {
    title: [
      'O servidor está longe ou a rota é ruim',
      'O servidor está longe ou a rota é má',
      'The server is far or the route is poor',
      'El servidor está lejos o la ruta es mala',
      'Le serveur est loin ou la route est mauvaise',
    ],
    text: [
      'A sua internet responde bem mais rápido do que o ping que você vê no jogo. A diferença nasce depois da sua casa.',
      'A sua internet responde bem mais rápido do que o ping que vê no jogo. A diferença nasce depois da sua casa.',
      'Your internet responds much faster than the ping you see in game. The gap starts beyond your home.',
      'Tu internet responde mucho más rápido que el ping que ves en el juego. La diferencia nace fuera de tu casa.',
      'Votre connexion répond bien plus vite que le ping affiché en jeu. L’écart se crée au-delà de chez vous.',
    ],
    fixes: [
      [
        'Diminua o ping máximo da busca de partidas; o passo está na aba “No CS2”.',
        'Diminua o ping máximo da procura de partidas; o passo está no separador “No CS2”.',
        'Lower the maximum matchmaking ping; the step is in the “In CS2” tab.',
        'Baja el ping máximo de la búsqueda de partidas; el paso está en la pestaña “En CS2”.',
        'Réduisez le ping maximal de la recherche de match ; l’étape est dans l’onglet « Dans CS2 ».',
      ],
      [
        'Em grupo, o servidor pode ficar perto dos amigos e longe de você. Compare jogando sozinho.',
        'Em grupo, o servidor pode ficar perto dos amigos e longe de si. Compare a jogar sozinho.',
        'In a party, the server may be close to your friends and far from you. Compare by queueing alone.',
        'En grupo, el servidor puede quedar cerca de tus amigos y lejos de ti. Compara jugando solo.',
        'En groupe, le serveur peut être proche de vos amis et loin de vous. Comparez en jouant seul.',
      ],
      [
        'Está perto do servidor e o ping segue alto? Peça ao provedor para verificar a rota.',
        'Está perto do servidor e o ping continua alto? Peça à operadora para verificar a rota.',
        'Close to the server and ping still high? Ask your provider to check the route.',
        '¿Estás cerca del servidor y el ping sigue alto? Pide a tu proveedor que revise la ruta.',
        'Proche du serveur et ping toujours élevé ? Demandez au fournisseur de vérifier la route.',
      ],
    ],
  },
  needCable: {
    title: [
      'Falta um teste para achar a causa',
      'Falta um teste para encontrar a causa',
      'One more test will find the cause',
      'Falta una prueba para hallar la causa',
      'Encore un test pour trouver la cause',
    ],
    text: [
      'A ligação oscila no Wi-Fi. Meça no cabo para saber se a culpa é do Wi-Fi ou do provedor.',
      'A ligação oscila no Wi-Fi. Meça por cabo para saber se a culpa é do Wi-Fi ou da operadora.',
      'Your connection is uneven on Wi-Fi. Measure on cable to tell Wi-Fi from provider.',
      'La conexión oscila por Wi-Fi. Mide por cable para saber si la culpa es del Wi-Fi o del proveedor.',
      'La connexion varie en Wi-Fi. Mesurez en câble pour distinguer le Wi-Fi du fournisseur.',
    ],
    fixes: [],
  },
  needBusy: {
    title: [
      'Até aqui, tudo estável',
      'Até aqui, tudo estável',
      'Stable so far',
      'Hasta aquí, todo estable',
      'Stable jusqu’ici',
    ],
    text: [
      'Falta medir com outro aparelho usando a internet. É aí que muitos problemas aparecem.',
      'Falta medir com outro aparelho a usar a internet. É aí que muitos problemas aparecem.',
      'Now measure while another device is online. That is when many problems show up.',
      'Falta medir con otro dispositivo usando internet. Ahí aparecen muchos problemas.',
      'Il reste à mesurer avec un autre appareil connecté. C’est là que beaucoup de problèmes apparaissent.',
    ],
    fixes: [],
  },
  fine: {
    title: [
      'A sua conexão está estável',
      'A sua ligação está estável',
      'Your connection is stable',
      'Tu conexión está estable',
      'Votre connexion est stable',
    ],
    text: [
      'Os testes não mostraram problema na sua internet neste momento.',
      'Os testes não mostraram problemas na sua internet neste momento.',
      'The tests found no problem with your internet right now.',
      'Las pruebas no mostraron problemas en tu internet en este momento.',
      'Les tests ne montrent aucun problème de connexion pour le moment.',
    ],
    fixes: [
      [
        'O jogo ainda engasga? Pode ser queda de FPS. Use o bônus Kit de configuração do CS2.',
        'O jogo ainda engasga? Pode ser queda de FPS. Use o bónus Kit de configuração do CS2.',
        'Game still stuttering? It may be FPS drops. Try the CS2 config kit bonus.',
        '¿El juego aún se traba? Pueden ser caídas de FPS. Usa el bono Kit de configuración de CS2.',
        'Le jeu saccade encore ? Ce sont peut-être des chutes de FPS. Essayez le bonus Kit de configuration CS2.',
      ],
      [
        'O problema só aparece em certos horários? Meça de novo quando ele acontecer.',
        'O problema só aparece a certas horas? Meça de novo quando acontecer.',
        'Only happens at certain times? Measure again when it does.',
        '¿Solo pasa a ciertas horas? Mide otra vez cuando ocurra.',
        'Cela n’arrive qu’à certaines heures ? Mesurez à nouveau à ce moment-là.',
      ],
      [
        'Anote o ping do CS2 no campo acima para descartar a distância do servidor.',
        'Anote o ping do CS2 no campo acima para excluir a distância do servidor.',
        'Enter your CS2 ping in the field above to rule out server distance.',
        'Anota el ping de CS2 en el campo de arriba para descartar la distancia al servidor.',
        'Saisissez votre ping CS2 dans le champ ci-dessus pour écarter la distance du serveur.',
      ],
    ],
  },
} satisfies Record<string, { title: T5; text: T5; fixes: T5[] }>;

const GAME: T5[] = [
  [
    'Mostrar o ping e os problemas de rede na tela: Configurações › Jogo › Telemetria (Telemetry). Escolha “sempre” enquanto investiga.',
    'Mostrar o ping e os problemas de rede no ecrã: Definições › Jogo › Telemetria (Telemetry). Escolha “sempre” enquanto investiga.',
    'Show ping and network problems on screen: Settings › Game › Telemetry. Choose “always” while you investigate.',
    'Mostrar el ping y los problemas de red en pantalla: Configuración › Juego › Telemetría (Telemetry). Elige “siempre” mientras investigas.',
    'Afficher le ping et les problèmes réseau : Paramètres › Jeu › Télémétrie (Telemetry). Choisissez « toujours » le temps du diagnostic.',
  ],
  [
    'Diminuir o ping máximo aceito na busca de partidas (Max Acceptable Matchmaking Ping), se você cai em servidores distantes. A fila pode demorar mais.',
    'Diminuir o ping máximo aceite na procura de partidas (Max Acceptable Matchmaking Ping), se cai em servidores distantes. A fila pode demorar mais.',
    'Lower Max Acceptable Matchmaking Ping if you land on distant servers. Queues may take longer.',
    'Bajar el ping máximo aceptado en la búsqueda de partidas (Max Acceptable Matchmaking Ping) si caes en servidores lejanos. La cola puede tardar más.',
    'Réduire le ping maximal accepté en recherche de match (Max Acceptable Matchmaking Ping) si vous tombez sur des serveurs lointains. L’attente peut s’allonger.',
  ],
  [
    'Só se ainda houver perda depois das correções: usar 1 pacote em “suavizar perda de pacotes” (Buffering to smooth over packet loss / jitter). Suaviza os pulos, mas soma um pouco de atraso.',
    'Só se ainda houver perda depois das correções: usar 1 pacote em “suavizar perda de pacotes” (Buffering to smooth over packet loss / jitter). Suaviza os saltos, mas soma um pouco de atraso.',
    'Only if you still lose packets after the fixes: set Buffering to smooth over packet loss / jitter to 1 packet. It smooths skips but adds a little delay.',
    'Solo si aún hay pérdida después de las correcciones: usar 1 paquete en “suavizar pérdida de paquetes” (Buffering to smooth over packet loss / jitter). Suaviza los saltos, pero suma un poco de retraso.',
    'Seulement si des pertes persistent après les corrections : régler sur 1 paquet l’option de lissage des pertes (Buffering to smooth over packet loss / jitter). Elle adoucit les saccades mais ajoute un léger délai.',
  ],
  [
    'Na Steam, impedir downloads durante o jogo: Configurações › Downloads.',
    'Na Steam, impedir transferências durante o jogo: Definições › Transferências.',
    'In Steam, stop downloads while you play: Settings › Downloads.',
    'En Steam, impedir descargas durante el juego: Parámetros › Descargas.',
    'Dans Steam, bloquer les téléchargements en jeu : Paramètres › Téléchargements.',
  ],
];

export const NET_TEXTS: T5[] = [
  ...Object.values(UI),
  ...Object.values(FINDINGS).flatMap((f) => [f.title, f.text, ...f.fixes]),
  ...GAME,
];

export function netBody(l: Locale): string {
  const t = (x: T5) => e(pick(x, l));
  const findings = Object.fromEntries(
    Object.entries(FINDINGS).map(([k, f]) => [
      k,
      { title: pick(f.title, l), text: pick(f.text, l), fixes: f.fixes.map((x) => pick(x, l)) },
    ]),
  );
  const note = `<p class="note">${t(UI.legend)}</p><p class="note">${t(UI.limits)}</p>`;
  return tool(
    'net',
    { ui: texts(UI, l), findings, edge: EDGE, locale: l },
    l,
    `${tabs([
      ['test', pick(UI.test, l)],
      ['diag', pick(UI.diag, l)],
      ['game', pick(UI.game, l)],
      ['isp', pick(UI.isp, l)],
    ])}
<div class="panels">
${panel(
  'test',
  pick(UI.test, l),
  `${tiles(
    'link',
    pick(UI.link, l),
    [
      { value: 'wifi', label: pick(UI.wifi, l) },
      { value: 'cable', label: pick(UI.cable, l) },
    ],
    'wifi',
    'small',
  )}
<ol class="steps net-steps" data-steps></ol>
<div class="net-stage">${ring('<span class="ring-big" data-live></span><span class="ring-sub" data-live-sub></span>')}
<div class="net-side"><p class="stage-text" data-how aria-live="polite"></p>
<div class="row"><button class="btn btn-lg" type="button" data-go></button><button class="btn ghost btn-lg" type="button" data-again hidden>${t(UI.again)}</button></div></div>
<div class="net-bars" data-bars aria-hidden="true"></div></div>`,
  true,
)}
${panel(
  'diag',
  pick(UI.diag, l),
  `<div class="net-found" data-found aria-live="polite"></div>
<label class="num net-ping"><span>${t(UI.ping)}</span><input id="bt-ping" type="number" inputmode="numeric" min="1" max="999" autocomplete="off"><small class="note">${t(UI.pingHint)}</small></label>
<div class="net-results" data-results></div>${note}`,
)}
${panel(
  'game',
  pick(UI.game, l),
  `<p class="lead">${t(UI.gameLead)}</p>${checks(
    'game',
    GAME.map((x) => pick(x, l)),
  )}`,
)}
${panel('isp', pick(UI.isp, l), `<p class="lead" data-isp-lead></p><div class="net-isp" data-isp hidden><p class="net-msg" data-isp-text></p><button class="btn" type="button" data-isp-copy>${t(UI.copy)}</button></div>`)}
</div>`,
  );
}
