/**
 * Bônus do plano anual (dono, 01/01/2027): a lista e os textos da página, nos 5 idiomas.
 * A lista começa vazia: o dono ainda vai definir os bônus. Para pôr um no ar, acrescente um item em `BONUSES`; o
 * card, a página dele e a trava do anual já funcionam.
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
  /** Conteúdo da página do bônus, em HTML já escapado. Só é gerado para quem tem o anual. */
  body: (l: Locale) => string;
}

export const BONUSES: Bonus[] = [];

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
