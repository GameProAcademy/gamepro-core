/**
 * Parte de baixo da /subscribe (pedido do dono, 01/01/2027): o que vem no Passe, alunos e dúvidas.
 * Os planos continuam na primeira dobra; isto só aparece ao rolar.
 *
 * Só material verdadeiro: as telas são as mesmas demonstrações do gamepro.gg, as falas são de alunos reais do curso
 * (uso autorizado pelo dono em 25/12/2026; não reescrever) e as respostas seguem o que o produto faz hoje.
 */
import type { Locale } from '../identity/users.js';
import { escapeHtml } from '../interaction/html.js';

interface Copy {
  more: string;
  insideTitle: string;
  rounds: [string, string];
  coach: [string, string];
  academy: [string, string];
  voicesTitle: string;
  voicesNote: string;
  /** r4kill, shumi, fofes — na ordem de STUDENTS. */
  quotes: [string, string, string];
  faqTitle: string;
  /** Cobrança com teste grátis e sem ele: a página mostra só a que vale agora. */
  chargeTrial: [string, string];
  charge: [string, string];
  faq: [string, string][];
  plans: string;
}

const STUDENTS = [
  ['r4kill', 'Renê “R4kill” Sousa'],
  ['shumi', 'Diego “Shumi” Barbosa Santos'],
  ['fofes', 'Carol “FoFeS” Fernanda de Andrade'],
] as const;

const QUOTES_PT: Copy['quotes'] = [
  'tem só uns 7 dias que comecei a ver os vídeos e tals e minha patente subiu demais.. que doido, curti demais as aulas. é só ver elas e praticar lá que sobe mesmo de patente bem fácil. já me chamaram pra um time vou começar a competir nos camps aqui da região',
  'Nossa, é muito bom mesmo. sensacional esse curso de cs. minha mira melhorou bastante, os spray e tudo mais. tô assistindo e praticando todo dia pra ficar bom e ir pros campeonatos',
  'Amoooo CS ❤️❤️❤️ Resolvi fazer esse curso pra melhorar minhas habilidades e tô achando incrível, é muita coisa boa e tô subindo de patente bem rápido. O que eu quero mesmo é montar um time de meninas aqui na minha cidade… Adorei, muito obrigadaa vou realizar meu sonho',
];

const COPY: Record<Locale, Copy> = {
  'pt-BR': {
    more: 'Ver o que vem no Passe',
    insideTitle: 'O que você abre logo depois de entrar',
    rounds: [
      'Sua partida, round a round',
      'Envie a demo e veja duelos, trocas, economia e o momento em que cada round virou.',
    ],
    coach: [
      'Um treinador que conhece o seu jogo',
      'Pergunte o que quiser. O AI Coach responde com base nas suas partidas e mostra quantas usou.',
    ],
    academy: [
      'Aulas para corrigir o que apareceu',
      '25 cursos e mais de 480 aulas: mira, economia, posicionamento por mapa, mentalidade e carreira.',
    ],
    voicesTitle: 'O que dizem os alunos da Academy',
    voicesNote: 'Experiência de cada aluno. O resultado depende do seu treino.',
    quotes: QUOTES_PT,
    faqTitle: 'Dúvidas antes de assinar',
    chargeTrial: [
      'Quando o meu cartão é cobrado?',
      'Só depois dos {days} dias grátis, no valor do plano que você escolheu. Avisamos por e-mail antes da cobrança.',
    ],
    charge: [
      'Quando o meu cartão é cobrado?',
      'Na hora da assinatura e depois a cada mês ou ano, conforme o plano escolhido.',
    ],
    faq: [
      [
        'O que são os bônus do anual?',
        'Ferramentas para usar com o jogo: plano de treino de 30 dias, kit de configuração, calls em 4 idiomas, kit anti-tilt e diagnóstico de conexão, além de 30 dias de livros digitais no Buks Space. Abrem 7 dias depois do primeiro pagamento confirmado, e avisamos por e-mail.',
      ],
      [
        'Como eu cancelo?',
        'Entre em id.gamepro.gg, abra “Minha assinatura” e cancele por lá, sem falar com ninguém. O acesso continua até o fim do período.',
      ],
      [
        'Quais demos posso enviar?',
        'Arquivos .dem de CS2: Premier, rankeadas da Steam, FACEIT, Gamers Club e outras origens compatíveis.',
      ],
      [
        'Preciso conectar a Steam ou a FACEIT?',
        'Não é obrigatório. Vincular a Steam só ajuda a identificar você dentro das demos.',
      ],
      [
        'Funciona no celular?',
        'Sim, no navegador do computador e do celular. Também dá para instalar como aplicativo.',
      ],
      [
        'O Passe garante que vou subir de patente?',
        'Não. Ninguém pode garantir resultado. O Passe mostra onde você erra e o que treinar; a evolução depende do seu treino.',
      ],
    ],
    plans: 'Voltar aos planos',
  },
  'pt-PT': {
    more: 'Ver o que inclui o Passe',
    insideTitle: 'O que abre logo depois de entrar',
    rounds: [
      'A sua partida, ronda a ronda',
      'Envie a demo e veja duelos, trocas, economia e o momento em que cada ronda virou.',
    ],
    coach: [
      'Um treinador que conhece o seu jogo',
      'Pergunte o que quiser. O AI Coach responde com base nas suas partidas e mostra quantas usou.',
    ],
    academy: [
      'Aulas para corrigir o que apareceu',
      '25 cursos e mais de 480 aulas: mira, economia, posicionamento por mapa, mentalidade e carreira.',
    ],
    voicesTitle: 'O que dizem os alunos da Academy',
    voicesNote: 'Experiência de cada aluno. O resultado depende do seu treino.',
    quotes: QUOTES_PT,
    faqTitle: 'Dúvidas antes de subscrever',
    chargeTrial: [
      'Quando é cobrado o meu cartão?',
      'Só depois dos {days} dias grátis, no valor do plano que escolheu. Avisamos por e-mail antes da cobrança.',
    ],
    charge: [
      'Quando é cobrado o meu cartão?',
      'No momento da subscrição e depois a cada mês ou ano, conforme o plano escolhido.',
    ],
    faq: [
      [
        'O que são os bónus do anual?',
        'Ferramentas para usar com o jogo: plano de treino de 30 dias, kit de configuração, calls em 4 idiomas, kit anti-tilt e diagnóstico de ligação, além de 30 dias de livros digitais no Buks Space. Abrem 7 dias depois do primeiro pagamento confirmado, e avisamos por e-mail.',
      ],
      [
        'Como cancelo?',
        'Entre em id.gamepro.gg, abra “A minha subscrição” e cancele aí, sem falar com ninguém. O acesso continua até ao fim do período.',
      ],
      [
        'Que demos posso enviar?',
        'Ficheiros .dem de CS2: Premier, rankeadas da Steam, FACEIT, Gamers Club e outras origens compatíveis.',
      ],
      [
        'Tenho de associar a Steam ou a FACEIT?',
        'Não é obrigatório. Associar a Steam só ajuda a identificá-lo dentro das demos.',
      ],
      [
        'Funciona no telemóvel?',
        'Sim, no navegador do computador e do telemóvel. Também pode instalar como aplicação.',
      ],
      [
        'O Passe garante que vou subir de patente?',
        'Não. Ninguém pode garantir resultados. O Passe mostra onde erra e o que treinar; a evolução depende do seu treino.',
      ],
    ],
    plans: 'Voltar aos planos',
  },
  en: {
    more: 'See what’s in the Pass',
    insideTitle: 'What you open right after signing up',
    rounds: [
      'Your match, round by round',
      'Upload the demo and see duels, trades, economy and the moment each round turned.',
    ],
    coach: [
      'A coach that knows your game',
      'Ask anything. The AI Coach answers from your matches and shows how many it used.',
    ],
    academy: [
      'Lessons to fix what showed up',
      '25 courses and 480+ lessons: aim, economy, map positioning, mindset and career.',
    ],
    voicesTitle: 'What Academy students say',
    voicesNote: 'Each student’s own experience. Results depend on your practice.',
    quotes: [
      'it’s only been like 7 days since I started watching the videos and my rank has shot up.. crazy, I loved the lessons. just watch them, practice, and you really do rank up pretty easily. a team already reached out to me, I’m going to start competing in the tournaments around here',
      'Wow, it’s really good. this cs course is sensational. my aim got a lot better, sprays and everything. I’m watching and practicing every day to get good and go to tournaments',
      'I looove CS ❤️❤️❤️ I decided to take this course to improve my skills and I’m finding it amazing, there’s so much good stuff and I’m ranking up really fast. What I really want is to put together a girls’ team here in my city… Loved it, thank you so much, I’m going to make my dream come true',
    ],
    faqTitle: 'Questions before you subscribe',
    chargeTrial: [
      'When is my card charged?',
      'Only after the {days} free days, for the plan you chose. We email you before the charge.',
    ],
    charge: [
      'When is my card charged?',
      'When you subscribe, and then every month or year depending on your plan.',
    ],
    faq: [
      [
        'What are the yearly bonuses?',
        'Tools to use alongside the game: a 30-day training plan, a config kit, callouts in 4 languages, an anti-tilt kit and a connection check, plus 30 days of digital books on Buks Space. They open 7 days after your first confirmed payment, and we email you.',
      ],
      [
        'How do I cancel?',
        'Go to id.gamepro.gg, open “My subscription” and cancel there, no need to talk to anyone. Access continues until the end of the period.',
      ],
      [
        'Which demos can I upload?',
        'CS2 .dem files: Premier, Steam ranked, FACEIT, Gamers Club and other compatible sources.',
      ],
      [
        'Do I need to connect Steam or FACEIT?',
        'No. Linking Steam only helps identify you inside the demos.',
      ],
      [
        'Does it work on mobile?',
        'Yes, in desktop and mobile browsers. You can also install it as an app.',
      ],
      [
        'Does the Pass guarantee I’ll rank up?',
        'No. Nobody can guarantee results. The Pass shows where you slip and what to practice; progress depends on your training.',
      ],
    ],
    plans: 'Back to the plans',
  },
  es: {
    more: 'Ver qué incluye el Pase',
    insideTitle: 'Lo que abres apenas entras',
    rounds: [
      'Tu partida, ronda por ronda',
      'Sube la demo y mira duelos, trades, economía y el momento en que cambió cada ronda.',
    ],
    coach: [
      'Un entrenador que conoce tu juego',
      'Pregunta lo que quieras. El AI Coach responde con base en tus partidas y muestra cuántas usó.',
    ],
    academy: [
      'Clases para corregir lo que apareció',
      '25 cursos y más de 480 clases: puntería, economía, posiciones por mapa, mentalidad y carrera.',
    ],
    voicesTitle: 'Lo que dicen los alumnos de la Academy',
    voicesNote: 'Experiencia de cada alumno. El resultado depende de tu práctica.',
    quotes: [
      'hace solo unos 7 días que empecé a ver los videos y mi rango subió muchísimo.. qué locura, me encantaron las clases. es solo verlas y practicar, y de verdad se sube de rango bastante fácil. ya me llamaron de un equipo, voy a empezar a competir en los torneos de mi zona',
      'Guau, es muy bueno de verdad. sensacional este curso de cs. mi puntería mejoró bastante, los sprays y todo lo demás. estoy viendo y practicando todos los días para ser bueno e ir a los campeonatos',
      'Amoooo el CS ❤️❤️❤️ Decidí hacer este curso para mejorar mis habilidades y me está pareciendo increíble, hay muchísimas cosas buenas y estoy subiendo de rango muy rápido. Lo que de verdad quiero es armar un equipo de chicas aquí en mi ciudad… Me encantó, muchas graciasss, voy a cumplir mi sueño',
    ],
    faqTitle: 'Dudas antes de suscribirte',
    chargeTrial: [
      '¿Cuándo se cobra mi tarjeta?',
      'Solo después de los {days} días gratis, por el plan que elegiste. Te avisamos por correo antes del cobro.',
    ],
    charge: [
      '¿Cuándo se cobra mi tarjeta?',
      'Al suscribirte y después cada mes o año, según el plan elegido.',
    ],
    faq: [
      [
        '¿Qué son los bonos del anual?',
        'Herramientas para usar con el juego: plan de entrenamiento de 30 días, kit de configuración, calls en 4 idiomas, kit anti-tilt y diagnóstico de conexión, además de 30 días de libros digitales en Buks Space. Se abren 7 días después del primer pago confirmado y te avisamos por correo.',
      ],
      [
        '¿Cómo cancelo?',
        'Entra en id.gamepro.gg, abre “Mi suscripción” y cancela ahí, sin hablar con nadie. El acceso sigue hasta el final del período.',
      ],
      [
        '¿Qué demos puedo subir?',
        'Archivos .dem de CS2: Premier, competitivo de Steam, FACEIT, Gamers Club y otros orígenes compatibles.',
      ],
      [
        '¿Tengo que conectar Steam o FACEIT?',
        'No es obligatorio. Vincular Steam solo ayuda a identificarte dentro de las demos.',
      ],
      [
        '¿Funciona en el celular?',
        'Sí, en el navegador de la computadora y del celular. También se puede instalar como app.',
      ],
      [
        '¿El Pase garantiza que voy a subir de rango?',
        'No. Nadie puede garantizar resultados. El Pase muestra dónde fallas y qué entrenar; la evolución depende de tu práctica.',
      ],
    ],
    plans: 'Volver a los planes',
  },
  fr: {
    more: 'Voir ce que contient le Pass',
    insideTitle: 'Ce que vous ouvrez dès votre arrivée',
    rounds: [
      'Votre match, round par round',
      'Envoyez la démo et voyez les duels, les trades, l’économie et le moment où chaque round a basculé.',
    ],
    coach: [
      'Un coach qui connaît votre jeu',
      'Posez vos questions. L’AI Coach répond à partir de vos matchs et indique combien il en a utilisé.',
    ],
    academy: [
      'Des leçons pour corriger ce qui ressort',
      '25 cours et plus de 480 leçons : visée, économie, placement par carte, mental et carrière.',
    ],
    voicesTitle: 'Ce que disent les élèves de l’Academy',
    voicesNote: 'Expérience de chaque élève. Le résultat dépend de votre entraînement.',
    quotes: [
      'ça fait seulement 7 jours que j’ai commencé à regarder les vidéos et mon rang a grimpé de ouf.. c’est dingue, j’ai adoré les cours. il suffit de les regarder, de pratiquer, et on monte vraiment en rang assez facilement. une équipe m’a déjà contacté, je vais commencer à jouer les tournois de ma région',
      'Wow, c’est vraiment très bien. ce cours de cs est sensationnel. mon aim s’est bien améliorée, les sprays et tout le reste. je regarde et je pratique tous les jours pour devenir bon et aller aux tournois',
      'J’adoooore CS ❤️❤️❤️ J’ai décidé de suivre ce cours pour m’améliorer et je le trouve incroyable, il y a plein de bonnes choses et je monte en rang très vite. Ce que je veux vraiment, c’est monter une équipe de filles dans ma ville… J’ai adoré, merci beaucouuup, je vais réaliser mon rêve',
    ],
    faqTitle: 'Vos questions avant de vous abonner',
    chargeTrial: [
      'Quand ma carte est-elle débitée ?',
      'Seulement après les {days} jours gratuits, au prix de la formule choisie. Nous vous prévenons par e-mail avant.',
    ],
    charge: [
      'Quand ma carte est-elle débitée ?',
      'À l’abonnement, puis chaque mois ou chaque année selon la formule choisie.',
    ],
    faq: [
      [
        'Que sont les bonus de l’annuel ?',
        'Des outils à utiliser avec le jeu : plan d’entraînement de 30 jours, kit de configuration, calls en 4 langues, kit anti-tilt et diagnostic de connexion, plus 30 jours de livres numériques sur Buks Space. Ils s’ouvrent 7 jours après le premier paiement confirmé, et nous vous prévenons par e-mail.',
      ],
      [
        'Comment résilier ?',
        'Allez sur id.gamepro.gg, ouvrez « Mon abonnement » et résiliez vous-même, sans parler à personne. L’accès continue jusqu’à la fin de la période.',
      ],
      [
        'Quelles démos puis-je envoyer ?',
        'Des fichiers .dem de CS2 : Premier, compétitif Steam, FACEIT, Gamers Club et autres sources compatibles.',
      ],
      [
        'Dois-je connecter Steam ou FACEIT ?',
        'Ce n’est pas obligatoire. Lier Steam aide seulement à vous identifier dans les démos.',
      ],
      [
        'Est-ce que ça marche sur mobile ?',
        'Oui, dans le navigateur de l’ordinateur et du téléphone. Vous pouvez aussi l’installer comme application.',
      ],
      [
        'Le Pass garantit-il que je vais monter en rang ?',
        'Non. Personne ne peut garantir un résultat. Le Pass montre où vous perdez et quoi travailler ; la progression dépend de votre entraînement.',
      ],
    ],
    plans: 'Revenir aux formules',
  },
};

/** Link da primeira dobra para o que vem abaixo. */
export function moreLink(locale: Locale): string {
  return `<a class="pp-more-link" href="#inside">${escapeHtml(COPY[locale].more)} <span aria-hidden="true">↓</span></a>`;
}

export function subscribeMoreHtml(locale: Locale, trialDays: number): string {
  const c = COPY[locale];
  const shot = (name: string, [title, text]: [string, string]) =>
    `<article class="pp-shot"><img src="/assets/product/${name}-${locale}.webp" alt="" width="760" height="551" loading="lazy" decoding="async"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></article>`;
  const voices = STUDENTS.map(
    ([id, name], i) =>
      `<figure class="pp-voice"><blockquote>${escapeHtml(c.quotes[i] ?? '')}</blockquote><figcaption><img src="/assets/product/aluno-${id}.webp" alt="" width="44" height="44" loading="lazy" decoding="async"><span><b>${escapeHtml(name)}</b>CS2</span></figcaption></figure>`,
  ).join('');
  const faq = [trialDays > 0 ? c.chargeTrial : c.charge, ...c.faq]
    .map(
      ([q, a]) =>
        `<details class="pp-q"><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a.replace('{days}', String(trialDays)))}</p></details>`,
    )
    .join('');
  return `<div class="pp-more" data-subscribe-more>
  <section id="inside" aria-labelledby="pp-inside-h"><h2 class="pp-h2" id="pp-inside-h">${escapeHtml(c.insideTitle)}</h2>
    <div class="pp-shots">${shot('rounds', c.rounds)}${shot('coach', c.coach)}${shot('academy', c.academy)}</div></section>
  <section aria-labelledby="pp-voices-h"><h2 class="pp-h2" id="pp-voices-h">${escapeHtml(c.voicesTitle)}</h2>
    <div class="pp-voices">${voices}</div><p class="pp-small">${escapeHtml(c.voicesNote)}</p></section>
  <section class="pp-faq" aria-labelledby="pp-faq-h"><h2 class="pp-h2" id="pp-faq-h">${escapeHtml(c.faqTitle)}</h2>
    <div>${faq}</div></section>
  <p class="pp-back"><a class="pp-cta pp-cta-a" href="#main">${escapeHtml(c.plans)}</a></p>
</div>`;
}
