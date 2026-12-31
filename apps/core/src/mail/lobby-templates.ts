/**
 * Boas-vindas do Lobby e convites para o Passe (pedido do dono, 31/12/2026). Mesmo layout e blocos dos outros
 * e-mails (`./cs2pro/*`). O convite é divulgação: só vai a quem aceitou novidades por e-mail e sempre leva o
 * link de descadastro. Nada aqui promete preço, desconto ou resultado.
 */
import type { Locale } from '../identity/users.js';
import {
  button,
  divider,
  fallbackLink,
  heading,
  muted,
  notice,
  paragraph,
} from './cs2pro/email.components.js';
import { renderEmailLayout } from './cs2pro/email.layout.js';
import { EMAIL_THEME as T, escapeHtml } from './cs2pro/email.theme.js';
import type { EmailVars, RenderedEmail } from './templates.js';

/** Um convite a cada 4 dias, sem repetir. Acabou a lista, param. */
export const PASS_INVITES = 8;
export type InviteTemplate = `pass_invite_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type LobbyTemplate = 'lobby_welcome' | InviteTemplate;
export const inviteTemplate = (step: number) => `pass_invite_${step}` as InviteTemplate;
export const isLobbyTemplate = (name: string): name is LobbyTemplate =>
  name === 'lobby_welcome' || /^pass_invite_[1-8]$/.test(name);

interface Copy {
  hi: string;
  fallback: string;
  welcome: {
    subject: string;
    title: string;
    intro: string;
    what: string;
    cta: string;
    info: string;
    footer: string;
  };
  /** [assunto, título, texto] */
  invites: [string, string, string][];
  pass: string;
  cta: string;
  footer: string;
  unsubscribe: string;
}

const COPY: Record<Locale, Copy> = {
  'pt-BR': {
    hi: 'Fala',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    welcome: {
      subject: 'Bem-vindo ao GamePro Lobby 🎮',
      title: 'Seu lugar no Lobby está pronto',
      intro:
        'O GamePro Lobby é a rede de quem joga: um lugar para achar gente do seu jogo, montar equipe e trocar ideia. É grátis, e a sua conta GamePro já vale lá.',
      what: 'Comece escolhendo os jogos que você joga, entre numa comunidade e use o Jogar Junto para achar parceiros. Você também pode abrir uma sala para assistir partidas com os amigos.',
      cta: 'Entrar no Lobby',
      info: 'O botão entra direto na sua conta, funciona uma única vez e vale por 3 dias. Depois disso, acesse lobby.gamepro.gg e clique em Entrar; se não lembrar a senha, peça um link de acesso por e-mail.',
      footer: 'Você recebe este e-mail porque tem uma conta GamePro ID.',
    },
    invites: [
      [
        'Você já está no Lobby. E o resto do jogo?',
        'O Lobby é só a entrada',
        'No Lobby você acha com quem jogar. Com o Passe GamePro, você descobre como jogar melhor: o CS2 INSIGHTS analisa suas partidas e a Academy ensina o que falta.',
      ],
      [
        'Você sabe por que perdeu a última partida?',
        'A demo sabe a resposta',
        'Azar, lag, time ruim… ou a mesma decisão errada de sempre? Envie a demo ao CS2 INSIGHTS e veja o que aconteceu, com números da sua própria partida.',
      ],
      [
        'Qual é o seu DNA de jogador?',
        'Descubra o seu Player DNA',
        'Entry, suporte, lurker, AWPer: o que você acha que é nem sempre é o que as suas partidas mostram. O Player DNA lê o seu jogo e mostra seus pontos fortes e o que está te segurando.',
      ],
      [
        'Um treinador que já viu as suas partidas',
        'Pergunte ao AI Coach',
        'Nada de dica genérica. O AI Coach do CS2 INSIGHTS responde olhando as partidas que você enviou. Pergunte o que treinar hoje e por quê.',
      ],
      [
        'Uma hora de treino: por onde você começa?',
        'Treino com direção rende mais',
        'Entrar no deathmatch e torcer não é plano. O CS2 INSIGHTS monta o seu treino a partir dos erros que aparecem nas suas partidas.',
      ],
      [
        'Mira não ganha partida sozinha',
        'A outra metade do jogo se aprende',
        'Mentalidade, comunicação, leitura de jogo. Na GamePro Academy, as aulas são em vídeo, no seu ritmo, e você continua de onde parou.',
      ],
      [
        'Qual mapa você deveria parar de banir?',
        'Seus mapas, com números',
        'O CS2 INSIGHTS separa o seu desempenho por mapa. Às vezes o mapa que você evita é justamente onde você joga melhor.',
      ],
      [
        'Última chamada do Passe (por aqui) 👋',
        'Este é o último convite desta série',
        'Não queremos encher a sua caixa. Se quiser evoluir com análise das suas partidas e aulas, o Passe está aqui. Se não, sem problema: o Lobby continua grátis e seu.',
      ],
    ],
    pass: 'Um só Passe GamePro libera o CS2 INSIGHTS e a GamePro Academy. O Lobby continua grátis.',
    cta: 'Conhecer o Passe GamePro',
    footer:
      'Você recebe este convite porque aceitou receber novidades por e-mail ao criar sua conta GamePro ID.',
    unsubscribe: 'Não quero mais receber convites',
  },
  'pt-PT': {
    hi: 'Olá',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    welcome: {
      subject: 'Bem-vindo ao GamePro Lobby 🎮',
      title: 'O seu lugar no Lobby está pronto',
      intro:
        'O GamePro Lobby é a rede de quem joga: um sítio para encontrar pessoas do seu jogo, formar equipa e conversar. É grátis, e a sua conta GamePro já é válida lá.',
      what: 'Comece por escolher os jogos que joga, entre numa comunidade e use o Jogar Junto para encontrar parceiros. Também pode abrir uma sala para ver partidas com os amigos.',
      cta: 'Entrar no Lobby',
      info: 'O botão entra diretamente na sua conta, funciona uma única vez e é válido durante 3 dias. Depois disso, aceda a lobby.gamepro.gg e clique em Entrar; se não se lembrar da palavra-passe, peça uma ligação de acesso por e-mail.',
      footer: 'Recebe este e-mail porque tem uma conta GamePro ID.',
    },
    invites: [
      [
        'Já está no Lobby. E o resto do jogo?',
        'O Lobby é só a entrada',
        'No Lobby encontra com quem jogar. Com o Passe GamePro, descobre como jogar melhor: o CS2 INSIGHTS analisa as suas partidas e a Academy ensina o que falta.',
      ],
      [
        'Sabe porque perdeu a última partida?',
        'A demo sabe a resposta',
        'Azar, lag, má equipa… ou a mesma decisão errada de sempre? Envie a demo para o CS2 INSIGHTS e veja o que aconteceu, com números da sua própria partida.',
      ],
      [
        'Qual é o seu ADN de jogador?',
        'Descubra o seu Player DNA',
        'Entry, suporte, lurker, AWPer: o que acha que é nem sempre é o que as suas partidas mostram. O Player DNA lê o seu jogo e mostra os pontos fortes e o que o está a travar.',
      ],
      [
        'Um treinador que já viu as suas partidas',
        'Pergunte ao AI Coach',
        'Nada de dicas genéricas. O AI Coach do CS2 INSIGHTS responde com base nas partidas que enviou. Pergunte o que treinar hoje e porquê.',
      ],
      [
        'Uma hora de treino: por onde começa?',
        'Treino com direção rende mais',
        'Entrar no deathmatch e esperar pelo melhor não é um plano. O CS2 INSIGHTS monta o seu treino a partir dos erros que aparecem nas suas partidas.',
      ],
      [
        'A mira não ganha partidas sozinha',
        'A outra metade do jogo aprende-se',
        'Mentalidade, comunicação, leitura de jogo. Na GamePro Academy, as aulas são em vídeo, ao seu ritmo, e continua de onde parou.',
      ],
      [
        'Que mapa devia deixar de banir?',
        'Os seus mapas, com números',
        'O CS2 INSIGHTS separa o seu desempenho por mapa. Às vezes, o mapa que evita é precisamente aquele em que joga melhor.',
      ],
      [
        'Última chamada do Passe (por aqui) 👋',
        'Este é o último convite desta série',
        'Não queremos encher a sua caixa de correio. Se quiser evoluir com análise das suas partidas e aulas, o Passe está aqui. Se não, sem problema: o Lobby continua grátis e seu.',
      ],
    ],
    pass: 'Um só Passe GamePro dá acesso ao CS2 INSIGHTS e à GamePro Academy. O Lobby continua grátis.',
    cta: 'Conhecer o Passe GamePro',
    footer:
      'Recebe este convite porque aceitou receber novidades por e-mail ao criar a sua conta GamePro ID.',
    unsubscribe: 'Não quero receber mais convites',
  },
  en: {
    hi: 'Hey',
    fallback: 'If the button does not work, copy and paste this address into your browser:',
    welcome: {
      subject: 'Welcome to the GamePro Lobby 🎮',
      title: 'Your spot in the Lobby is ready',
      intro:
        'The GamePro Lobby is the network for people who play: find others who love your game, build a team and hang out. It is free, and your GamePro account already works there.',
      what: 'Start by picking the games you play, join a community and look for teammates. You can also open a room to watch matches with friends.',
      cta: 'Enter the Lobby',
      info: 'The button signs you in directly, works once and is valid for 3 days. After that, go to lobby.gamepro.gg and sign in; if you do not remember your password, request a sign-in link by email.',
      footer: 'You are receiving this email because you have a GamePro ID account.',
    },
    invites: [
      [
        'You are in the Lobby. What about the rest?',
        'The Lobby is just the entrance',
        'In the Lobby you find people to play with. With the GamePro Pass you find out how to play better: CS2 INSIGHTS analyzes your matches and the Academy teaches what is missing.',
      ],
      [
        'Do you know why you lost your last match?',
        'The demo knows',
        'Bad luck, lag, bad teammates… or the same wrong call as always? Send the demo to CS2 INSIGHTS and see what happened, with numbers from your own match.',
      ],
      [
        'What is your player DNA?',
        'Discover your Player DNA',
        'Entry, support, lurker, AWPer: what you think you are is not always what your matches show. Player DNA reads your game and shows your strengths and what is holding you back.',
      ],
      [
        'A coach that has already seen your matches',
        'Ask the AI Coach',
        'No generic tips. The CS2 INSIGHTS AI Coach answers by looking at the matches you sent. Ask what to train today, and why.',
      ],
      [
        'One hour to train: where do you start?',
        'Training pays off when it has a direction',
        'Joining a deathmatch and hoping is not a plan. CS2 INSIGHTS builds your training from the mistakes that show up in your matches.',
      ],
      [
        'Aim does not win matches alone',
        'The other half of the game can be learned',
        'Mindset, communication, game sense. GamePro Academy lessons are on video, at your own pace, and you pick up where you left off.',
      ],
      [
        'Which map should you stop banning?',
        'Your maps, in numbers',
        'CS2 INSIGHTS breaks down your performance by map. Sometimes the map you avoid is the one you play best.',
      ],
      [
        'Last call for the Pass (from us) 👋',
        'This is the last invite in this series',
        'We do not want to flood your inbox. If you want to improve with match analysis and lessons, the Pass is here. If not, no problem: the Lobby stays free and yours.',
      ],
    ],
    pass: 'One GamePro Pass unlocks CS2 INSIGHTS and GamePro Academy. The Lobby stays free.',
    cta: 'See the GamePro Pass',
    footer:
      'You are receiving this invite because you agreed to get news by email when you created your GamePro ID.',
    unsubscribe: 'I do not want more invites',
  },
  es: {
    hi: 'Hola',
    fallback: 'Si el botón no funciona, copia y pega esta dirección en el navegador:',
    welcome: {
      subject: 'Bienvenido al GamePro Lobby 🎮',
      title: 'Tu lugar en el Lobby está listo',
      intro:
        'El GamePro Lobby es la red de quienes juegan: un lugar para encontrar gente de tu juego, armar equipo y charlar. Es gratis, y tu cuenta GamePro ya funciona allí.',
      what: 'Empieza eligiendo los juegos que juegas, entra en una comunidad y busca compañeros para jugar. También puedes abrir una sala para ver partidas con amigos.',
      cta: 'Entrar al Lobby',
      info: 'El botón entra directo en tu cuenta, funciona una sola vez y vale por 3 días. Después, ve a lobby.gamepro.gg y pulsa Entrar; si no recuerdas la contraseña, pide un enlace de acceso por correo.',
      footer: 'Recibes este correo porque tienes una cuenta GamePro ID.',
    },
    invites: [
      [
        'Ya estás en el Lobby. ¿Y el resto del juego?',
        'El Lobby es solo la entrada',
        'En el Lobby encuentras con quién jugar. Con el Pase GamePro descubres cómo jugar mejor: CS2 INSIGHTS analiza tus partidas y la Academy enseña lo que falta.',
      ],
      [
        '¿Sabes por qué perdiste la última partida?',
        'La demo sabe la respuesta',
        'Mala suerte, lag, mal equipo… ¿o la misma decisión equivocada de siempre? Envía la demo a CS2 INSIGHTS y mira qué pasó, con números de tu propia partida.',
      ],
      [
        '¿Cuál es tu ADN de jugador?',
        'Descubre tu Player DNA',
        'Entry, soporte, lurker, AWPer: lo que crees que eres no siempre es lo que muestran tus partidas. Player DNA lee tu juego y muestra tus puntos fuertes y lo que te frena.',
      ],
      [
        'Un entrenador que ya vio tus partidas',
        'Pregúntale al AI Coach',
        'Nada de consejos genéricos. El AI Coach de CS2 INSIGHTS responde mirando las partidas que enviaste. Pregúntale qué entrenar hoy y por qué.',
      ],
      [
        'Una hora de entrenamiento: ¿por dónde empiezas?',
        'Entrenar con dirección rinde más',
        'Entrar a un deathmatch y cruzar los dedos no es un plan. CS2 INSIGHTS arma tu entrenamiento a partir de los errores que aparecen en tus partidas.',
      ],
      [
        'La puntería no gana partidas sola',
        'La otra mitad del juego se aprende',
        'Mentalidad, comunicación, lectura de juego. En GamePro Academy las clases son en video, a tu ritmo, y sigues donde lo dejaste.',
      ],
      [
        '¿Qué mapa deberías dejar de banear?',
        'Tus mapas, con números',
        'CS2 INSIGHTS separa tu rendimiento por mapa. A veces el mapa que evitas es justo donde mejor juegas.',
      ],
      [
        'Última llamada del Pase (por aquí) 👋',
        'Esta es la última invitación de la serie',
        'No queremos llenar tu bandeja. Si quieres mejorar con análisis de tus partidas y clases, el Pase está aquí. Si no, no pasa nada: el Lobby sigue siendo gratis y tuyo.',
      ],
    ],
    pass: 'Un solo Pase GamePro da acceso a CS2 INSIGHTS y GamePro Academy. El Lobby sigue siendo gratis.',
    cta: 'Conocer el Pase GamePro',
    footer:
      'Recibes esta invitación porque aceptaste recibir novedades por correo al crear tu cuenta GamePro ID.',
    unsubscribe: 'No quiero recibir más invitaciones',
  },
  fr: {
    hi: 'Salut',
    fallback: 'Si le bouton ne fonctionne pas, copie et colle cette adresse dans ton navigateur :',
    welcome: {
      subject: 'Bienvenue dans le GamePro Lobby 🎮',
      title: 'Ta place dans le Lobby est prête',
      intro:
        'Le GamePro Lobby est le réseau de ceux qui jouent : un endroit pour trouver des joueurs de ton jeu, monter une équipe et discuter. C’est gratuit, et ton compte GamePro y fonctionne déjà.',
      what: 'Commence par choisir tes jeux, rejoins une communauté et trouve des partenaires. Tu peux aussi ouvrir un salon pour regarder des matchs entre amis.',
      cta: 'Entrer dans le Lobby',
      info: 'Le bouton te connecte directement, fonctionne une seule fois et reste valable 3 jours. Ensuite, va sur lobby.gamepro.gg et connecte-toi ; si tu as oublié ton mot de passe, demande un lien de connexion par e-mail.',
      footer: 'Tu reçois cet e-mail car tu as un compte GamePro ID.',
    },
    invites: [
      [
        'Tu es dans le Lobby. Et le reste du jeu ?',
        'Le Lobby n’est que l’entrée',
        'Dans le Lobby, tu trouves avec qui jouer. Avec le Pass GamePro, tu découvres comment mieux jouer : CS2 INSIGHTS analyse tes matchs et l’Academy t’apprend ce qui manque.',
      ],
      [
        'Sais-tu pourquoi tu as perdu ton dernier match ?',
        'La démo connaît la réponse',
        'Malchance, lag, mauvaise équipe… ou toujours la même mauvaise décision ? Envoie la démo à CS2 INSIGHTS et vois ce qui s’est passé, avec les chiffres de ton propre match.',
      ],
      [
        'Quel est ton ADN de joueur ?',
        'Découvre ton Player DNA',
        'Entry, support, lurker, AWPer : ce que tu crois être n’est pas toujours ce que montrent tes matchs. Le Player DNA lit ton jeu et montre tes points forts et ce qui te freine.',
      ],
      [
        'Un coach qui a déjà vu tes matchs',
        'Demande à l’AI Coach',
        'Pas de conseils génériques. L’AI Coach de CS2 INSIGHTS répond en regardant les matchs que tu as envoyés. Demande-lui quoi travailler aujourd’hui, et pourquoi.',
      ],
      [
        'Une heure d’entraînement : par où commencer ?',
        'Un entraînement ciblé rapporte plus',
        'Lancer un deathmatch et croiser les doigts n’est pas un plan. CS2 INSIGHTS construit ton entraînement à partir des erreurs visibles dans tes matchs.',
      ],
      [
        'La visée ne gagne pas les matchs toute seule',
        'L’autre moitié du jeu s’apprend',
        'Mental, communication, lecture du jeu. Les cours de GamePro Academy sont en vidéo, à ton rythme, et tu reprends là où tu t’es arrêté.',
      ],
      [
        'Quelle carte devrais-tu arrêter de bannir ?',
        'Tes cartes, en chiffres',
        'CS2 INSIGHTS détaille tes performances par carte. Parfois, la carte que tu évites est justement celle où tu joues le mieux.',
      ],
      [
        'Dernier appel pour le Pass (de notre part) 👋',
        'C’est la dernière invitation de la série',
        'On ne veut pas remplir ta boîte. Si tu veux progresser avec l’analyse de tes matchs et des cours, le Pass est là. Sinon, aucun souci : le Lobby reste gratuit et à toi.',
      ],
    ],
    pass: 'Un seul Pass GamePro débloque CS2 INSIGHTS et GamePro Academy. Le Lobby reste gratuit.',
    cta: 'Découvrir le Pass GamePro',
    footer:
      'Tu reçois cette invitation car tu as accepté de recevoir les nouveautés par e-mail en créant ton GamePro ID.',
    unsubscribe: 'Je ne veux plus recevoir d’invitations',
  },
};

export function renderLobbyEmail(
  name: LobbyTemplate,
  locale: Locale,
  vars: EmailVars,
): RenderedEmail {
  const c = COPY[locale];
  const url = vars.url ?? '';
  const greet = (text: string) => (vars.name ? `${c.hi}, ${vars.name}! ${text}` : text);
  if (name === 'lobby_welcome') {
    const w = c.welcome;
    return {
      subject: w.subject,
      html: renderEmailLayout({
        subject: w.subject,
        preheader: w.intro,
        body: [
          heading(w.title),
          paragraph(greet(w.intro)),
          paragraph(w.what),
          button(w.cta, url),
          fallbackLink(c.fallback, url),
          notice(w.info, 'info'),
        ].join('\n'),
        footerNote: w.footer,
        lang: locale,
      }),
      text: [w.title, greet(w.intro), w.what, `${w.cta}: ${url}`, w.info, w.footer].join('\n\n'),
    };
  }
  // Convite sem descadastro não sai.
  if (!vars.unsubscribeUrl) throw new Error('unsubscribe_required');
  const [subject, title, intro] = c.invites[Number(name.slice(-1)) - 1] as [string, string, string];
  return {
    subject,
    html: renderEmailLayout({
      subject,
      preheader: intro,
      body: [
        heading(title),
        paragraph(greet(intro)),
        paragraph(c.pass),
        button(c.cta, url),
        fallbackLink(c.fallback, url),
        divider(),
        muted(c.footer),
        `<p style="margin:0;font-family:${T.fontFamily};font-size:12px;line-height:1.5;"><a href="${escapeHtml(vars.unsubscribeUrl)}" style="color:${T.textMuted};text-decoration:underline;">${escapeHtml(c.unsubscribe)}</a></p>`,
      ].join('\n'),
      footerNote: 'GamePro',
      lang: locale,
    }),
    text: [
      title,
      greet(intro),
      c.pass,
      `${c.cta}: ${url}`,
      c.footer,
      `${c.unsubscribe}: ${vars.unsubscribeUrl}`,
    ].join('\n\n'),
  };
}
