/**
 * Bônus do plano anual (dono, 01/01/2027): a lista e os textos da página, nos 5 idiomas.
 * Para pôr um no ar, acrescente um item em `BONUSES`, com `url` (link externo) ou `body` (página própria); o card e a
 * trava já funcionam.
 * As ferramentas ficam em `tools/`; o JavaScript delas, em `tools/client.ts` (/assets/bonus.js).
 * Cada texto é uma tupla de 5 idiomas (`t5.ts`).
 */
import type { Locale } from '../identity/users.js';
import type { Icon } from '../ui/art.js';
import { pick, type T5 } from './t5.js';
import { callsBody } from './tools/calls.js';
import { configBody } from './tools/config.js';
import { GUIDES, type Guide } from './tools/guide.js';
import { EDGE_ORIGIN, netBody } from './tools/net.js';
import { planBody } from './tools/plan.js';
import { tiltBody } from './tools/tilt.js';

export { pick, type T5 };

export interface Bonus {
  /** Endereço: /account/bonus/<slug>. */
  slug: string;
  icon: Icon;
  title: T5;
  short: T5;
  /** Dias de espera depois do primeiro pagamento confirmado (`access.ts`). Sem valor: abre com o anual. */
  waitDays?: number;
  /**
   * Quando o bônus entrou no ar (ISO, UTC). Para quem já tinha passado do prazo, ele abriu nesse momento: é daí que
   * conta o aviso por e-mail (`notify.ts`). Preencha em todo bônus novo.
   */
  since?: string;
  /** Link externo do bônus. Só sai do servidor para quem já pode abrir. */
  url?: string;
  /** Conteúdo da página do bônus, em HTML já escapado. Só é gerado para quem já pode abrir. */
  body?: (l: Locale) => string;
  /** Endereço de fora que a ferramenta consulta pelo navegador: entra na CSP só desta página. */
  connect?: string;
  /** Explicação que abre por cima da ferramenta a cada entrada. Obrigatória em todo bônus com `body`. */
  guide?: Guide;
}

/** Todos abrem juntos: 7 dias depois do primeiro pagamento confirmado (14 dias desde a assinatura com teste grátis). */
const WAIT_DAYS = 7;
/** Publicação das ferramentas. O Buks Space usa a mesma data, para sair tudo num aviso só. */
const SINCE = '2027-01-02T09:00:00Z';

export const BONUSES: Bonus[] = [
  {
    slug: 'plano-de-treino',
    icon: 'target',
    title: [
      'Plano de treino de 30 dias',
      'Plano de treino de 30 dias',
      '30-day training plan',
      'Plan de entrenamiento de 30 días',
      'Plan d’entraînement de 30 jours',
    ],
    short: [
      'Diga quanto tempo você tem, o foco e o mapa. A ferramenta monta os 30 dias, cronometra cada bloco e marca o seu progresso.',
      'Diga quanto tempo tem, o foco e o mapa. A ferramenta monta os 30 dias, cronometra cada bloco e regista o seu progresso.',
      'Pick your daily time, focus and map. The tool builds all 30 days, times each block and tracks your progress.',
      'Elige tu tiempo diario, el enfoque y el mapa. La herramienta arma los 30 días, cronometra cada bloque y guarda tu progreso.',
      'Choisissez votre temps par jour, l’objectif et la carte. L’outil prépare les 30 jours, chronomètre chaque bloc et suit vos progrès.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    body: planBody,
    guide: GUIDES.plan,
  },
  {
    slug: 'kit-de-configuracao',
    icon: 'bolt',
    title: [
      'Kit de configuração do CS2',
      'Kit de configuração do CS2',
      'CS2 config kit',
      'Kit de configuración de CS2',
      'Kit de configuration CS2',
    ],
    short: [
      'Ajustes de vídeo para o seu PC, cálculo de sensibilidade e arquivos .cfg prontos para baixar, com o antes e depois do FPS.',
      'Definições de vídeo para o seu PC, cálculo de sensibilidade e ficheiros .cfg prontos a descarregar, com o antes e depois do FPS.',
      'Video settings for your PC, a sensitivity calculator and ready-to-download .cfg files, with an FPS before-and-after check.',
      'Ajustes de video para tu PC, cálculo de sensibilidad y archivos .cfg listos para descargar, con el antes y después de los FPS.',
      'Réglages vidéo pour votre PC, calcul de sensibilité et fichiers .cfg prêts à télécharger, avec un comparatif de FPS avant/après.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    body: configBody,
    guide: GUIDES.config,
  },
  {
    slug: 'calls-de-bolso',
    icon: 'globe',
    title: [
      'Calls de bolso em 4 idiomas',
      'Calls de bolso em 4 idiomas',
      'Pocket callouts in 4 languages',
      'Calls de bolsillo en 4 idiomas',
      'Calls de poche en 4 langues',
    ],
    short: [
      'As frases que resolvem um round, no idioma do seu time. Ouça a pronúncia, copie para o chat ou crie teclas de atalho.',
      'As frases que resolvem uma ronda, no idioma da sua equipa. Ouça a pronúncia, copie para o chat ou crie teclas de atalho.',
      'The lines that win rounds, in your team’s language. Hear them, copy them to chat or turn them into key binds.',
      'Las frases que resuelven una ronda, en el idioma de tu equipo. Escucha la pronunciación, cópialas al chat o crea atajos de teclado.',
      'Les phrases qui font gagner un round, dans la langue de votre équipe. Écoutez-les, copiez-les dans le chat ou créez des raccourcis.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    body: callsBody,
    guide: GUIDES.calls,
  },
  {
    slug: 'anti-tilt',
    icon: 'shield',
    title: ['Kit anti-tilt', 'Kit anti-tilt', 'Anti-tilt kit', 'Kit anti-tilt', 'Kit anti-tilt'],
    short: [
      'Um checklist antes da fila, a sua regra de parada e um diário que mostra quando você joga melhor.',
      'Uma lista antes da fila, a sua regra de paragem e um diário que mostra quando joga melhor.',
      'A pre-queue checklist, your own stop rule and a journal that shows when you play best.',
      'Una lista antes de la cola, tu regla para parar y un diario que muestra cuándo juegas mejor.',
      'Une checklist avant la file, votre règle d’arrêt et un journal qui montre quand vous jouez le mieux.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    body: tiltBody,
    guide: GUIDES.tilt,
  },
  {
    slug: 'diagnostico-de-conexao',
    icon: 'link',
    title: [
      'Diagnóstico de conexão',
      'Diagnóstico de ligação',
      'Connection check',
      'Diagnóstico de conexión',
      'Diagnostic de connexion',
    ],
    short: [
      'Três testes de 30 segundos mostram se o lag vem do Wi-Fi, do provedor, da casa usando a internet ou da distância do servidor, e como corrigir.',
      'Três testes de 30 segundos mostram se o lag vem do Wi-Fi, da operadora, da casa a usar a internet ou da distância do servidor, e como corrigir.',
      'Three 30-second tests show whether lag comes from Wi-Fi, your provider, the rest of the house or server distance, and how to fix it.',
      'Tres pruebas de 30 segundos muestran si el lag viene del Wi-Fi, del proveedor, de la casa usando internet o de la distancia al servidor, y cómo corregirlo.',
      'Trois tests de 30 secondes montrent si le lag vient du Wi-Fi, du fournisseur, du reste de la maison ou de la distance du serveur, et comment y remédier.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    body: netBody,
    connect: EDGE_ORIGIN,
    guide: GUIDES.net,
  },
  {
    slug: 'buks-space',
    icon: 'book',
    title: [
      '30 dias grátis no Buks Space',
      '30 dias grátis no Buks Space',
      '30 free days on Buks Space',
      '30 días gratis en Buks Space',
      '30 jours gratuits sur Buks Space',
    ],
    short: [
      'Mais de 1.400 livros digitais para ler e ouvir. A ativação pede um cartão; depois dos 30 dias, custa R$ 7,90 por mês. Cancele antes e não paga nada.',
      'Mais de 1.400 livros digitais para ler e ouvir. A ativação pede um cartão; depois dos 30 dias, custa R$ 7,90 (reais) por mês. Cancele antes e não paga nada.',
      'Over 1,400 digital books to read and listen to, on a site in Portuguese. Activation asks for a card; after 30 days it costs R$ 7.90 (Brazilian reais) a month. Cancel before then and pay nothing.',
      'Más de 1.400 libros digitales para leer y escuchar, en un sitio en portugués. La activación pide una tarjeta; después de los 30 días cuesta R$ 7,90 (reales) al mes. Cancela antes y no pagas nada.',
      'Plus de 1 400 livres numériques à lire et à écouter, sur un site en portugais. L’activation demande une carte ; après les 30 jours, c’est 7,90 R$ (réals) par mois. Annulez avant et vous ne payez rien.',
    ],
    waitDays: WAIT_DAYS,
    since: SINCE,
    url: 'https://buks.space/ativar/',
  },
];

/** Textos da página. */
export const UI = {
  soonTitle: [
    'Os bônus chegam em breve',
    'Os bónus chegam em breve',
    'Bonuses are coming soon',
    'Los bonos llegan pronto',
    'Les bonus arrivent bientôt',
  ],
  soonOpen: [
    'Estamos preparando os primeiros. Seu plano anual já garante o acesso: eles aparecem aqui assim que saírem.',
    'Estamos a preparar os primeiros. O seu plano anual já garante o acesso: aparecem aqui assim que saírem.',
    'We are preparing the first ones. Your yearly plan already includes them: they will show up here as soon as they are out.',
    'Estamos preparando los primeros. Tu plan anual ya te da acceso: aparecerán aquí en cuanto salgan.',
    'Nous préparons les premiers. Votre formule annuelle y donne déjà accès : ils apparaîtront ici dès leur sortie.',
  ],
  soonLocked: [
    'Estamos preparando os primeiros. Eles serão só para quem tem o Passe GamePro anual.',
    'Estamos a preparar os primeiros. Serão só para quem tem o Passe GamePro anual.',
    'We are preparing the first ones. They will be for yearly GamePro Pass members only.',
    'Estamos preparando los primeros. Serán solo para quienes tienen el Pase GamePro anual.',
    'Nous préparons les premiers. Ils seront réservés au Pass GamePro annuel.',
  ],
  nav: ['Bônus', 'Bónus', 'Bonuses', 'Bonos', 'Bonus'],
  lockedLead: [
    'Os bônus são exclusivos do Passe GamePro anual.',
    'Os bónus são exclusivos do Passe GamePro anual.',
    'Bonuses are exclusive to the yearly GamePro Pass.',
    'Los bonos son exclusivos del Pase GamePro anual.',
    'Les bonus sont réservés au Pass GamePro annuel.',
  ],
  openLead: [
    'Seu plano anual está ativo. Todos os bônus estão liberados.',
    'O seu plano anual está ativo. Todos os bónus estão disponíveis.',
    'Your yearly plan is active. Every bonus is unlocked.',
    'Tu plan anual está activo. Todos los bonos están desbloqueados.',
    'Votre formule annuelle est active. Tous les bonus sont débloqués.',
  ],
  waitLead: [
    'Seu plano anual está ativo. Cada bônus abre na data que aparece no card.',
    'O seu plano anual está ativo. Cada bónus abre na data que aparece no cartão.',
    'Your yearly plan is active. Each bonus opens on the date shown on its card.',
    'Tu plan anual está activo. Cada bono se abre en la fecha que aparece en su tarjeta.',
    'Votre formule annuelle est active. Chaque bonus s’ouvre à la date indiquée sur sa carte.',
  ],
  soonBadge: ['Em breve', 'Em breve', 'Coming up', 'Pronto', 'Bientôt'],
  opensOn: [
    'Abre em {date}',
    'Abre a {date}',
    'Opens on {date}',
    'Se abre el {date}',
    'Ouverture le {date}',
  ],
  waitRule: [
    'Abre {days} dias depois do primeiro pagamento confirmado.',
    'Abre {days} dias depois do primeiro pagamento confirmado.',
    'Opens {days} days after your first confirmed payment.',
    'Se abre {days} días después del primer pago confirmado.',
    'S’ouvre {days} jours après le premier paiement confirmé.',
  ],
  activate: ['Ativar', 'Ativar', 'Activate', 'Activar', 'Activer'],
  open: ['Abrir', 'Abrir', 'Open', 'Abrir', 'Ouvrir'],
  onlyYearly: [
    'Só no anual',
    'Só no anual',
    'Yearly only',
    'Solo en el anual',
    'Annuel uniquement',
  ],
  unlocked: ['Liberado', 'Disponível', 'Unlocked', 'Desbloqueado', 'Débloqué'],
  ctaTitle: [
    'Tenha acesso aos bônus com o anual',
    'Tenha acesso aos bónus com o anual',
    'Get the bonuses with the yearly plan',
    'Accede a los bonos con el anual',
    'Accédez aux bonus avec l’annuel',
  ],
  switchCta: [
    'Mudar para o anual',
    'Mudar para o anual',
    'Switch to yearly',
    'Cambiar al anual',
    'Passer à l’annuel',
  ],
  subscribeCta: [
    'Assinar o anual',
    'Subscrever o anual',
    'Get the yearly plan',
    'Suscribirme al anual',
    'S’abonner à l’annuel',
  ],
  manageCta: [
    'Ver minha assinatura',
    'Ver a minha subscrição',
    'View my subscription',
    'Ver mi suscripción',
    'Voir mon abonnement',
  ],
  perYear: [
    '{amount} por ano',
    '{amount} por ano',
    '{amount} per year',
    '{amount} al año',
    '{amount} par an',
  ],
  switchHint: [
    'Na próxima tela, a Stripe mostra quanto você paga hoje, já com o desconto do que sobrou do seu mês. Nada muda antes de você confirmar.',
    'No ecrã seguinte, a Stripe mostra quanto paga hoje, já com o desconto do que resta do seu mês. Nada muda antes de confirmar.',
    'On the next screen, Stripe shows what you pay today, minus what is left of your month. Nothing changes until you confirm.',
    'En la siguiente pantalla, Stripe muestra cuánto pagas hoy, ya con el descuento de lo que queda de tu mes. Nada cambia hasta que confirmes.',
    'À l’écran suivant, Stripe affiche le montant à payer aujourd’hui, moins ce qu’il reste de votre mois. Rien ne change avant votre confirmation.',
  ],
  manageHint: [
    'Sua assinatura precisa de atenção antes da troca: pode haver um pagamento pendente ou um cancelamento agendado.',
    'A sua subscrição precisa de atenção antes da mudança: pode haver um pagamento pendente ou um cancelamento agendado.',
    'Your subscription needs attention before switching: there may be a pending payment or a scheduled cancellation.',
    'Tu suscripción necesita atención antes del cambio: puede haber un pago pendiente o una cancelación programada.',
    'Votre abonnement demande une vérification avant le changement : un paiement en attente ou une résiliation programmée, par exemple.',
  ],
  waiting: [
    'Recebemos sua troca. Os bônus são liberados assim que a Stripe confirmar o pagamento; recarregue a página em alguns segundos.',
    'Recebemos a sua mudança. Os bónus ficam disponíveis assim que a Stripe confirmar o pagamento; recarregue a página dentro de alguns segundos.',
    'We got your switch. Bonuses unlock as soon as Stripe confirms the payment; reload the page in a few seconds.',
    'Recibimos tu cambio. Los bonos se desbloquean cuando Stripe confirme el pago; recarga la página en unos segundos.',
    'Votre changement est bien reçu. Les bonus se débloquent dès que Stripe confirme le paiement ; rechargez la page dans quelques secondes.',
  ],
  failed: [
    'Não foi possível abrir a troca agora. Tente de novo em alguns minutos.',
    'Não foi possível abrir a mudança agora. Tente de novo dentro de alguns minutos.',
    'We could not open the switch right now. Please try again in a few minutes.',
    'No pudimos abrir el cambio ahora. Inténtalo de nuevo en unos minutos.',
    'Impossible d’ouvrir le changement pour l’instant. Réessayez dans quelques minutes.',
  ],
  back: ['Todos os bônus', 'Todos os bónus', 'All bonuses', 'Todos los bonos', 'Tous les bonus'],
} satisfies Record<string, T5>;
