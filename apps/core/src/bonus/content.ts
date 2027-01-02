/**
 * Bônus do plano anual (dono, 01/01/2027): a lista e os textos da página, nos 5 idiomas.
 * Para pôr um no ar, acrescente um item em `BONUSES`, com `url` (link externo) ou `body` (página própria); o card e a
 * trava já funcionam.
 * Cada texto é uma tupla na ordem de `ORDER`: pt-BR, pt-PT, en, es, fr.
 */
import type { Locale } from '../identity/users.js';
import type { Icon } from '../ui/art.js';

export type T5 = readonly [string, string, string, string, string];
const ORDER: Record<Locale, number> = { 'pt-BR': 0, 'pt-PT': 1, en: 2, es: 3, fr: 4 };
export const pick = (t: T5, l: Locale): string => t[ORDER[l]] ?? t[0];

export interface Bonus {
  /** Endereço: /account/bonus/<slug>. */
  slug: string;
  icon: Icon;
  title: T5;
  short: T5;
  /** Dias de espera depois do primeiro pagamento confirmado (`access.ts`). Sem valor: abre com o anual. */
  waitDays?: number;
  /** Link externo do bônus. Só sai do servidor para quem já pode abrir. */
  url?: string;
  /** Conteúdo da página do bônus, em HTML já escapado. Só é gerado para quem já pode abrir. */
  body?: (l: Locale) => string;
}

export const BONUSES: Bonus[] = [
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
    waitDays: 7,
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
