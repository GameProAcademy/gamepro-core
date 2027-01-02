/**
 * Explicação que abre sempre que a pessoa entra num bônus (dono, 02/01/2027): o que é, para que serve e o passo a passo.
 * Os passos citam os botões com o mesmo nome que aparece na tela: mudou lá, muda aqui.
 */
import type { T5 } from '../t5.js';

export interface Guide {
  what: T5;
  why: T5;
  steps: readonly T5[];
}

export const GUIDES = {
  plan: {
    what: [
      'Um treinador de bolso que monta 30 dias de treino de CS2 para o tempo que você tem. Cada dia traz aquecimento, um exercício principal e uma revisão rápida.',
      'Um treinador de bolso que monta 30 dias de treino de CS2 para o tempo que tem. Cada dia traz aquecimento, um exercício principal e uma revisão rápida.',
      'A pocket coach that builds 30 days of CS2 practice around the time you have. Each day has a warm-up, one main drill and a quick review.',
      'Un entrenador de bolsillo que arma 30 días de práctica de CS2 según el tiempo que tienes. Cada día trae calentamiento, un ejercicio principal y una revisión rápida.',
      'Un coach de poche qui prépare 30 jours d’entraînement CS2 selon votre temps. Chaque jour comprend un échauffement, un exercice principal et un bilan rapide.',
    ],
    why: [
      'Para parar de jogar no automático e saber exatamente o que treinar em cada dia.',
      'Para deixar de jogar no automático e saber exatamente o que treinar em cada dia.',
      'To stop playing on autopilot and know exactly what to practice each day.',
      'Para dejar de jugar en automático y saber exactamente qué practicar cada día.',
      'Pour ne plus jouer en pilote automatique et savoir exactement quoi travailler chaque jour.',
    ],
    steps: [
      [
        'Escolha o tempo por dia, o foco e o mapa. Depois toque em “Criar plano”.',
        'Escolha o tempo por dia, o foco e o mapa. Depois toque em “Criar plano”.',
        'Pick your daily time, focus and map. Then tap “Create plan”.',
        'Elige el tiempo por día, el enfoque y el mapa. Luego toca “Crear plan”.',
        'Choisissez le temps par jour, l’objectif et la carte. Puis touchez « Créer le plan ».',
      ],
      [
        'Leia o exercício, abra o CS2 e toque em “Iniciar cronômetro”.',
        'Leia o exercício, abra o CS2 e toque em “Iniciar cronómetro”.',
        'Read the drill, open CS2 and tap “Start timer”.',
        'Lee el ejercicio, abre CS2 y toca “Iniciar cronómetro”.',
        'Lisez l’exercice, ouvrez CS2 et touchez « Lancer le chrono ».',
      ],
      [
        'Quando o tempo acaba, um som avisa e a próxima etapa começa sozinha.',
        'Quando o tempo acaba, um som avisa e a etapa seguinte começa sozinha.',
        'When time is up, a sound plays and the next step starts by itself.',
        'Cuando se acaba el tiempo, suena un aviso y la siguiente etapa empieza sola.',
        'À la fin du temps, un son retentit et l’étape suivante démarre toute seule.',
      ],
      [
        'No fim, toque em “Concluir o dia”. Amanhã, volte para o dia seguinte.',
        'No fim, toque em “Concluir o dia”. Amanhã, volte para o dia seguinte.',
        'At the end, tap “Mark day as done”. Come back tomorrow for the next day.',
        'Al final, toca “Completar el día”. Mañana, vuelve para el día siguiente.',
        'À la fin, touchez « Terminer la journée ». Revenez demain pour le jour suivant.',
      ],
    ],
  },
  config: {
    what: [
      'Um assistente que mostra como ajustar o CS2 para o seu PC e cria os arquivos de configuração prontos, sem você digitar comando por comando.',
      'Um assistente que mostra como ajustar o CS2 para o seu PC e cria os ficheiros de configuração prontos, sem escrever comando a comando.',
      'An assistant that shows how to set up CS2 for your PC and creates ready-made config files, so you never type commands one by one.',
      'Un asistente que muestra cómo ajustar CS2 para tu PC y crea los archivos de configuración listos, sin escribir comando por comando.',
      'Un assistant qui montre comment régler CS2 pour votre PC et crée les fichiers de configuration, sans taper les commandes une par une.',
    ],
    why: [
      'Para deixar o jogo mais fluido, acertar a sua sensibilidade e abrir um servidor de treino com um comando.',
      'Para deixar o jogo mais fluido, acertar a sua sensibilidade e abrir um servidor de treino com um comando.',
      'To make the game smoother, dial in your sensitivity and set up a practice server with one command.',
      'Para que el juego vaya más fluido, afinar tu sensibilidad y preparar un servidor de práctica con un comando.',
      'Pour un jeu plus fluide, une sensibilité bien réglée et un serveur d’entraînement prêt en une commande.',
    ],
    steps: [
      [
        'Em “Vídeo”, escolha o tipo do seu PC e copie os valores para o menu de vídeo do jogo.',
        'Em “Vídeo”, escolha o tipo do seu PC e copie os valores para o menu de vídeo do jogo.',
        'In “Video”, pick your type of PC and copy the values into the game’s video menu.',
        'En “Video”, elige tu tipo de PC y copia los valores en el menú de video del juego.',
        'Dans « Vidéo », choisissez votre type de PC et reportez les valeurs dans le menu vidéo du jeu.',
      ],
      [
        'Em “Sensibilidade”, digite o seu DPI e a sensibilidade para ver quantos centímetros você usa para girar.',
        'Em “Sensibilidade”, escreva o seu DPI e a sensibilidade para ver quantos centímetros usa para rodar.',
        'In “Sensitivity”, enter your DPI and sensitivity to see how many centimeters a full turn takes.',
        'En “Sensibilidad”, escribe tu DPI y tu sensibilidad para ver cuántos centímetros usas para girar.',
        'Dans « Sensibilité », entrez votre DPI et votre sensibilité pour voir combien de centimètres prend un tour.',
      ],
      [
        'Em “Arquivos”, baixe os dois arquivos, coloque na pasta do jogo e digite o comando no console. O passo a passo está na tela.',
        'Em “Ficheiros”, descarregue os dois ficheiros, coloque-os na pasta do jogo e escreva o comando na consola. O passo a passo está no ecrã.',
        'In “Files”, download both files, put them in the game folder and type the command in the console. The steps are on screen.',
        'En “Archivos”, descarga los dos archivos, ponlos en la carpeta del juego y escribe el comando en la consola. Los pasos están en pantalla.',
        'Dans « Fichiers », téléchargez les deux fichiers, placez-les dans le dossier du jeu et tapez la commande dans la console. Les étapes sont à l’écran.',
      ],
      [
        'O jogo ainda trava? Siga a lista em “Travadas” e compare o antes e depois em “FPS”.',
        'O jogo ainda engasga? Siga a lista em “Engasgos” e compare o antes e depois em “FPS”.',
        'Still stuttering? Follow the list in “Stutter” and compare before and after in “FPS”.',
        '¿Aún hay tirones? Sigue la lista en “Tirones” y compara el antes y el después en “FPS”.',
        'Ça saccade encore ? Suivez la liste dans « Saccades » et comparez avant et après dans « FPS ».',
      ],
    ],
  },
  calls: {
    what: [
      'Um tradutor de bolso com 36 frases curtas de jogo, prontas para falar ou mandar no chat do time em outro idioma.',
      'Um tradutor de bolso com 36 frases curtas de jogo, prontas a dizer ou a enviar no chat da equipa noutro idioma.',
      'A pocket translator with 36 short in-game lines, ready to say or send in team chat in another language.',
      'Un traductor de bolsillo con 36 frases cortas de juego, listas para decir o enviar en el chat del equipo en otro idioma.',
      'Un traducteur de poche avec 36 phrases de jeu courtes, prêtes à dire ou à envoyer dans le chat d’équipe dans une autre langue.',
    ],
    why: [
      'Para se entender com o time quando você cai com jogadores de outros países.',
      'Para se entender com a equipa quando calha com jogadores de outros países.',
      'To communicate with your team when you are matched with players from other countries.',
      'Para entenderte con tu equipo cuando te tocan jugadores de otros países.',
      'Pour vous comprendre avec votre équipe quand vous tombez avec des joueurs d’autres pays.',
    ],
    steps: [
      [
        'Escolha a bandeira do idioma que o seu time fala.',
        'Escolha a bandeira do idioma que a sua equipa fala.',
        'Pick the flag of the language your team speaks.',
        'Elige la bandera del idioma que habla tu equipo.',
        'Choisissez le drapeau de la langue de votre équipe.',
      ],
      [
        'Ache a frase pelo tema ou pela busca. A tradução para o seu idioma fica logo abaixo dela.',
        'Encontre a frase pelo tema ou pela pesquisa. A tradução para o seu idioma fica logo abaixo.',
        'Find a line by topic or search. Its meaning in your language is right below it.',
        'Encuentra la frase por tema o con el buscador. El significado en tu idioma está justo debajo.',
        'Trouvez la phrase par thème ou avec la recherche. Son sens dans votre langue est juste en dessous.',
      ],
      [
        'Toque em ▶ para ouvir a pronúncia, ou na frase para copiar e colar no chat do jogo.',
        'Toque em ▶ para ouvir a pronúncia, ou na frase para a copiar e colar no chat do jogo.',
        'Tap ▶ to hear it, or tap the line to copy it and paste it in the game chat.',
        'Toca ▶ para escuchar la pronunciación, o la frase para copiarla y pegarla en el chat del juego.',
        'Touchez ▶ pour l’écouter, ou la phrase pour la copier et la coller dans le chat du jeu.',
      ],
      [
        'Marque as favoritas com ☆ e, em “Atalhos de teclado”, escolha uma tecla para mandar cada uma durante a partida.',
        'Marque as favoritas com ☆ e, em “Atalhos de teclado”, escolha uma tecla para enviar cada uma durante a partida.',
        'Star your favorites with ☆ and, in “Key binds”, pick a key to send each one during a match.',
        'Marca tus favoritas con ☆ y, en “Atajos de teclado”, elige una tecla para enviar cada una durante la partida.',
        'Ajoutez vos favorites avec ☆ puis, dans « Raccourcis clavier », choisissez une touche pour envoyer chacune en match.',
      ],
    ],
  },
  tilt: {
    what: [
      'Um painel para cuidar da sua cabeça enquanto você joga: uma lista antes da fila, um limite de derrotas e um diário das partidas.',
      'Um painel para cuidar da sua cabeça enquanto joga: uma lista antes da fila, um limite de derrotas e um diário das partidas.',
      'A panel to look after your mindset while you play: a pre-queue checklist, a loss limit and a match journal.',
      'Un panel para cuidar tu cabeza mientras juegas: una lista antes de la cola, un límite de derrotas y un diario de partidas.',
      'Un tableau de bord pour garder la tête froide en jouant : une checklist avant la file, une limite de défaites et un journal des matchs.',
    ],
    why: [
      'Para não perder pontos jogando irritado e descobrir em que estado você joga melhor.',
      'Para não perder pontos a jogar irritado e descobrir em que estado joga melhor.',
      'To stop losing points by playing on edge, and find out which mood you play best in.',
      'Para no perder puntos jugando irritado y descubrir en qué estado juegas mejor.',
      'Pour ne plus perdre de points en jouant énervé et découvrir dans quel état vous jouez le mieux.',
    ],
    steps: [
      [
        'Antes de jogar, marque em “Antes da fila” o que já está certo. O anel mostra se é hora de entrar.',
        'Antes de jogar, marque em “Antes da fila” o que já está certo. O anel mostra se é hora de entrar.',
        'Before playing, tick what is ready in “Before you queue”. The ring shows if it is time to go in.',
        'Antes de jugar, marca en “Antes de la cola” lo que ya está listo. El anillo muestra si es hora de entrar.',
        'Avant de jouer, cochez dans « Avant la file » ce qui est prêt. L’anneau indique si c’est le moment.',
      ],
      [
        'Em “Sessão”, defina quantas derrotas seguidas e quantas partidas por dia são o seu limite.',
        'Em “Sessão”, defina quantas derrotas seguidas e quantas partidas por dia são o seu limite.',
        'In “Session”, set your limit for losses in a row and matches per day.',
        'En “Sesión”, define cuántas derrotas seguidas y cuántas partidas por día son tu límite.',
        'Dans « Session », fixez votre limite de défaites de suite et de matchs par jour.',
      ],
      [
        'Depois de cada partida, diga como você começou e toque em Vitória, Derrota ou Empate.',
        'Depois de cada partida, diga como começou e toque em Vitória, Derrota ou Empate.',
        'After each match, say how you felt going in and tap Win, Loss or Draw.',
        'Después de cada partida, di cómo empezaste y toca Victoria, Derrota o Empate.',
        'Après chaque match, indiquez votre état de départ et touchez Victoire, Défaite ou Nul.',
      ],
      [
        'Chegou ao limite? Um aviso sugere a pausa. Em “Diário”, compare os seus resultados por humor.',
        'Chegou ao limite? Um aviso sugere a pausa. Em “Diário”, compare os seus resultados por humor.',
        'Hit your limit? A notice suggests a break. In “Journal”, compare your results by mood.',
        '¿Llegaste al límite? Un aviso sugiere la pausa. En “Diario”, compara tus resultados por estado de ánimo.',
        'Limite atteinte ? Un message propose une pause. Dans « Journal », comparez vos résultats selon l’humeur.',
      ],
    ],
  },
  net: {
    what: [
      'Três testes de 30 segundos que medem se a sua internet é estável o bastante para jogar e mostram onde está a falha.',
      'Três testes de 30 segundos que medem se a sua internet é estável o suficiente para jogar e mostram onde está a falha.',
      'Three 30-second tests that check whether your internet is steady enough to play on, and show where it breaks down.',
      'Tres pruebas de 30 segundos que miden si tu internet es estable para jugar y muestran dónde está la falla.',
      'Trois tests de 30 secondes qui vérifient si votre connexion est assez stable pour jouer et montrent où ça coince.',
    ],
    why: [
      'Para descobrir se o lag vem do Wi-Fi, do provedor, da casa usando a internet ou da distância do servidor, antes de gastar dinheiro tentando resolver.',
      'Para descobrir se o lag vem do Wi-Fi, da operadora, da casa a usar a internet ou da distância do servidor, antes de gastar dinheiro a tentar resolver.',
      'To find out if lag comes from Wi-Fi, your provider, the rest of the house or server distance, before you spend money trying to fix it.',
      'Para descubrir si el lag viene del Wi-Fi, del proveedor, de la casa usando internet o de la distancia al servidor, antes de gastar dinero en resolverlo.',
      'Pour savoir si le lag vient du Wi-Fi, du fournisseur, du reste de la maison ou de la distance du serveur, avant de dépenser de l’argent.',
    ],
    steps: [
      [
        'Feche o jogo e abra esta página no aparelho em que você joga. Diga se ele usa Wi-Fi ou cabo.',
        'Feche o jogo e abra esta página no aparelho em que joga. Diga se usa Wi-Fi ou cabo.',
        'Close the game and open this page on the device you play on. Say whether it uses Wi-Fi or cable.',
        'Cierra el juego y abre esta página en el equipo con el que juegas. Indica si usa Wi-Fi o cable.',
        'Fermez le jeu et ouvrez cette page sur l’appareil avec lequel vous jouez. Indiquez s’il utilise le Wi-Fi ou le câble.',
      ],
      [
        'Em “Testar”, siga a instrução de cada teste e toque em “Medir por 30 segundos”.',
        'Em “Testar”, siga a instrução de cada teste e toque em “Medir durante 30 segundos”.',
        'In “Test”, follow the instruction for each test and tap “Measure for 30 seconds”.',
        'En “Probar”, sigue la instrucción de cada prueba y toca “Medir durante 30 segundos”.',
        'Dans « Tester », suivez la consigne de chaque test et touchez « Mesurer pendant 30 secondes ».',
      ],
      [
        'Abra “Diagnóstico” para ver a causa provável e o que fazer, na ordem. Depois de cada correção, meça de novo e compare.',
        'Abra “Diagnóstico” para ver a causa provável e o que fazer, por ordem. Depois de cada correção, meça de novo e compare.',
        'Open “Diagnosis” to see the likely cause and what to do, in order. After each fix, measure again and compare.',
        'Abre “Diagnóstico” para ver la causa probable y qué hacer, en orden. Después de cada corrección, mide otra vez y compara.',
        'Ouvrez « Diagnostic » pour voir la cause probable et quoi faire, dans l’ordre. Après chaque correction, mesurez à nouveau et comparez.',
      ],
      [
        'Veja em “No CS2” os ajustes do jogo. Se a falha for da linha, copie em “Provedor” a mensagem pronta para o suporte.',
        'Veja em “No CS2” as definições do jogo. Se a falha for da linha, copie em “Operadora” a mensagem pronta para o apoio.',
        'Check “In CS2” for the game settings. If the line is at fault, copy the ready support message from “Provider”.',
        'Mira en “En CS2” los ajustes del juego. Si la falla es de la línea, copia en “Proveedor” el mensaje listo para el soporte.',
        'Voyez dans « Dans CS2 » les réglages du jeu. Si la ligne est en cause, copiez dans « Fournisseur » le message prêt pour l’assistance.',
      ],
    ],
  },
} satisfies Record<string, Guide>;

export const GUIDE_TEXTS: T5[] = Object.values(GUIDES).flatMap((g) => [g.what, g.why, ...g.steps]);
