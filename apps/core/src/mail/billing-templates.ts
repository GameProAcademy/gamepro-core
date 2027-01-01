/**
 * E-mails de cobrança (Subscriptions & Billing). Mesmo layout e blocos do CS2 PRO (`./cs2pro/*`), na
 * composição de aviso (`renderSteamNotice` lá): título, saudação, detalhes, botão opcional, aviso e rodapé.
 * Só o texto é do GamePro ID. Nenhum e-mail leva dado de cartão, token de sessão ou segredo.
 */
import type { Locale } from '../identity/users.js';
import {
  button,
  detailList,
  divider,
  fallbackLink,
  heading,
  muted,
  notice,
  paragraph,
  type NoticeTone,
} from './cs2pro/email.components.js';
import { renderEmailLayout } from './cs2pro/email.layout.js';
import type { RenderedEmail } from './templates.js';

export const BILLING_TEMPLATES = [
  'billing_subscription_started',
  'billing_account_created',
  'billing_trial_started',
  'billing_trial_account_created',
  'billing_claim_subscription',
  'billing_payment_succeeded',
  'billing_payment_failed',
  'billing_access_suspended',
  'billing_access_restored',
  'billing_subscription_canceled',
  'billing_cancellation_scheduled',
  'billing_cancellation_reverted',
  'billing_plan_changed',
  'billing_renewal_upcoming',
  'billing_trial_will_end',
  'billing_refund_issued',
  'billing_dispute_access_paused',
  'billing_dispute_access_restored',
  'billing_admin_dispute_alert',
  'billing_admin_dead_letter',
  'billing_migration_welcome',
  'billing_payment_action_required',
  'billing_payment_reminder',
  'billing_access_final_notice',
] as const;
export type BillingTemplate = (typeof BILLING_TEMPLATES)[number];

export interface BillingEmailVars {
  name?: string;
  plan?: string;
  /** Valor já formatado na moeda e no idioma do destinatário. */
  amount?: string;
  /** Data já formatada. */
  date?: string;
  graceUntil?: string;
  url?: string;
  /** Endereço do segundo botão (`cta2`). */
  secondaryUrl?: string;
  /** Plataformas liberadas, já no idioma do destinatário (ex.: "CS2 INSIGHTS, Academy"). */
  platforms?: string;
  /** Para alertas administrativos: identificador técnico (evento, disputa). */
  reference?: string;
}

interface Copy {
  subject: string;
  title: string;
  intro: string;
  info?: string;
  cta?: string;
  /** Segundo botão (ex.: "Definir senha"), com `secondaryUrl`. */
  cta2?: string;
}

type Table = Record<BillingTemplate, Copy>;

interface Common {
  greeting: string;
  plan: string;
  amount: string;
  date: string;
  grace: string;
  reference: string;
  platforms: string;
  fallback: string;
  footer: string;
}

const COMMON: Record<Locale, Common> = {
  'pt-BR': {
    greeting: 'Olá',
    plan: 'Plano',
    amount: 'Valor',
    date: 'Data',
    grace: 'Acesso mantido até',
    reference: 'Referência',
    platforms: 'Plataformas liberadas',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    footer:
      'Você recebe este e-mail porque tem uma assinatura GamePro vinculada ao seu GamePro ID.',
  },
  'pt-PT': {
    greeting: 'Olá',
    plan: 'Plano',
    amount: 'Valor',
    date: 'Data',
    grace: 'Acesso mantido até',
    reference: 'Referência',
    platforms: 'Plataformas incluídas',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    footer: 'Recebe este e-mail porque tem uma subscrição GamePro associada ao seu GamePro ID.',
  },
  en: {
    greeting: 'Hi',
    plan: 'Plan',
    amount: 'Amount',
    date: 'Date',
    grace: 'Access kept until',
    reference: 'Reference',
    platforms: 'Platforms unlocked',
    fallback: 'If the button does not work, copy and paste this address into your browser:',
    footer:
      'You are receiving this email because a GamePro subscription is linked to your GamePro ID.',
  },
  es: {
    greeting: 'Hola',
    plan: 'Plan',
    amount: 'Importe',
    date: 'Fecha',
    grace: 'Acceso mantenido hasta',
    reference: 'Referencia',
    platforms: 'Plataformas incluidas',
    fallback: 'Si el botón no funciona, copia y pega esta dirección en el navegador:',
    footer: 'Recibes este correo porque tienes una suscripción GamePro vinculada a tu GamePro ID.',
  },
  fr: {
    greeting: 'Bonjour',
    plan: 'Formule',
    amount: 'Montant',
    date: 'Date',
    grace: 'Accès maintenu jusqu’au',
    reference: 'Référence',
    platforms: 'Plateformes débloquées',
    fallback:
      'Si le bouton ne fonctionne pas, copiez et collez cette adresse dans votre navigateur :',
    footer: 'Vous recevez cet e-mail car un abonnement GamePro est associé à votre GamePro ID.',
  },
};

const PT_BR: Table = {
  billing_subscription_started: {
    subject: 'Sua assinatura GamePro está ativa',
    title: 'Assinatura ativa',
    intro: 'Pagamento confirmado. Seu acesso já está liberado em todos os apps do seu plano.',
    cta: 'Ver minha assinatura',
  },
  billing_account_created: {
    subject: 'Bem-vindo ao Passe GamePro: seu acesso está pronto',
    title: 'Bem-vindo à GamePro',
    intro:
      'Recebemos o pagamento da sua assinatura e criamos o seu GamePro ID com este e-mail. Ele é a sua conta única em todas as plataformas incluídas no Passe.',
    info: 'O link de acesso funciona uma única vez e vale por 24 horas. O link para definir a senha vale por 72 horas; depois disso, use “Esqueci minha senha”. Precisa de ajuda? Escreva para support@gamepro.network.',
    cta: 'Entrar agora',
    cta2: 'Definir senha',
  },
  billing_trial_started: {
    subject: 'Seu teste grátis do Passe GamePro começou',
    title: 'Teste grátis ativado',
    intro:
      'Seu acesso a tudo do Passe GamePro já está liberado e nada foi cobrado hoje. Na data abaixo o teste termina e a assinatura é cobrada no cartão cadastrado.',
    info: 'Não quer continuar? Cancele antes dessa data em “Minha assinatura” e você não paga nada. Avisamos por e-mail antes da cobrança.',
    cta: 'Ver minha assinatura',
  },
  billing_trial_account_created: {
    subject: 'Bem-vindo ao Passe GamePro: seu teste grátis começou',
    title: 'Bem-vindo à GamePro',
    intro:
      'Seu teste grátis está ativo, nada foi cobrado hoje, e criamos o seu GamePro ID com este e-mail. Ele é a sua conta única em todas as plataformas incluídas no Passe. Na data abaixo o teste termina e a assinatura é cobrada no cartão cadastrado.',
    info: 'Não quer continuar? Cancele antes dessa data em “Minha assinatura” e você não paga nada. O link de acesso funciona uma única vez e vale por 24 horas; o link para definir a senha vale por 72 horas. Precisa de ajuda? Escreva para support@gamepro.network.',
    cta: 'Entrar agora',
    cta2: 'Definir senha',
  },
  billing_claim_subscription: {
    subject: 'Vincule sua assinatura ao seu GamePro ID',
    title: 'Confirme o vínculo da assinatura',
    intro:
      'Recebemos um pagamento com este e-mail, que já tem um GamePro ID. Por segurança, entre na sua conta e confirme o vínculo.',
    info: 'Se você não fez essa compra, ignore este e-mail: nada será vinculado sem a sua confirmação.',
    cta: 'Entrar e vincular',
  },
  billing_payment_succeeded: {
    subject: 'Pagamento recebido — GamePro',
    title: 'Pagamento recebido',
    intro: 'Obrigado! O pagamento da sua assinatura foi confirmado.',
    cta: 'Ver fatura',
  },
  billing_payment_failed: {
    subject: 'Não conseguimos cobrar sua assinatura GamePro',
    title: 'Falha no pagamento',
    intro:
      'A cobrança da sua assinatura não foi aprovada. Seu acesso continua liberado durante o período de carência.',
    info: 'Atualize a forma de pagamento para evitar a suspensão do acesso.',
    cta: 'Atualizar pagamento',
  },
  billing_access_suspended: {
    subject: 'Acesso da sua assinatura GamePro suspenso',
    title: 'Acesso suspenso',
    intro:
      'Não recebemos o pagamento e o período de carência terminou. Os benefícios pagos foram suspensos; sua conta GamePro ID continua ativa.',
    info: 'Assim que o pagamento for regularizado, o acesso volta automaticamente.',
    cta: 'Regularizar pagamento',
  },
  billing_access_restored: {
    subject: 'Acesso GamePro restabelecido',
    title: 'Acesso restabelecido',
    intro: 'Tudo certo com a sua assinatura. O acesso aos apps do seu plano foi restabelecido.',
    cta: 'Ver minha assinatura',
  },
  billing_subscription_canceled: {
    subject: 'Sua assinatura GamePro foi encerrada',
    title: 'Assinatura encerrada',
    intro:
      'Sua assinatura foi encerrada e os benefícios pagos foram removidos. Sua conta GamePro ID continua ativa.',
    info: 'Você pode assinar novamente quando quiser.',
    cta: 'Ver planos',
  },
  billing_cancellation_scheduled: {
    subject: 'Cancelamento agendado — GamePro',
    title: 'Cancelamento agendado',
    intro: 'Sua assinatura não será renovada. Você mantém o acesso até o fim do período já pago.',
    cta: 'Manter assinatura',
  },
  billing_cancellation_reverted: {
    subject: 'Sua assinatura GamePro continua ativa',
    title: 'Cancelamento desfeito',
    intro: 'Sua assinatura voltará a ser renovada normalmente.',
    cta: 'Ver minha assinatura',
  },
  billing_plan_changed: {
    subject: 'Seu plano GamePro foi alterado',
    title: 'Plano alterado',
    intro:
      'A alteração do seu plano foi aplicada. Valores proporcionais aparecem na próxima fatura.',
    cta: 'Ver minha assinatura',
  },
  billing_renewal_upcoming: {
    subject: 'Sua assinatura GamePro será renovada em breve',
    title: 'Renovação em breve',
    intro: 'Sua assinatura será renovada automaticamente na data abaixo.',
    info: 'Para alterar ou cancelar, acesse a área da assinatura antes da renovação.',
    cta: 'Gerenciar assinatura',
  },
  billing_trial_will_end: {
    subject: 'Seu período de teste GamePro está terminando',
    title: 'Fim do período de teste',
    intro:
      'Seu teste termina na data abaixo e a assinatura será cobrada automaticamente no cartão cadastrado.',
    info: 'Não quer continuar? Cancele antes dessa data em “Minha assinatura” e você não paga nada.',
    cta: 'Gerenciar assinatura',
  },
  billing_refund_issued: {
    subject: 'Reembolso processado — GamePro',
    title: 'Reembolso processado',
    intro:
      'Processamos um reembolso para você. O prazo para aparecer no extrato depende do seu banco.',
  },
  billing_dispute_access_paused: {
    subject: 'Acesso GamePro pausado por contestação de pagamento',
    title: 'Acesso pausado',
    intro:
      'Recebemos uma contestação de um pagamento desta assinatura. Enquanto ela estiver em análise, os benefícios desse plano ficam pausados. Outros produtos não são afetados.',
    info: 'Se a contestação não foi feita por você, responda a este e-mail ou fale com o suporte.',
  },
  billing_dispute_access_restored: {
    subject: 'Acesso GamePro restabelecido',
    title: 'Contestação resolvida',
    intro: 'A contestação foi resolvida e o acesso aos benefícios do seu plano foi restabelecido.',
    cta: 'Ver minha assinatura',
  },
  billing_admin_dispute_alert: {
    subject: '[GamePro Admin] Nova disputa de pagamento',
    title: 'Disputa aberta',
    intro:
      'Uma disputa foi aberta. Os direitos pagos da assinatura afetada foram suspensos até a revisão.',
    cta: 'Abrir no Admin',
  },
  billing_admin_dead_letter: {
    subject: '[GamePro Admin] Evento Stripe com falha definitiva',
    title: 'Evento em dead-letter',
    intro: 'Um evento da Stripe falhou em todas as tentativas e precisa de revisão.',
    cta: 'Abrir no Admin',
  },
  billing_migration_welcome: {
    subject: 'Sua assinatura agora está no GamePro ID',
    title: 'Bem-vindo ao GamePro ID',
    intro:
      'Sua assinatura continua a mesma, com as mesmas datas e valores. Agora ela é gerenciada pelo GamePro ID, sua conta única para todos os apps GamePro.',
    info: 'Nada muda na cobrança. Defina uma senha para acessar a área da assinatura.',
    cta: 'Acessar meu GamePro ID',
  },
  billing_payment_action_required: {
    subject: 'Confirme o pagamento da sua assinatura GamePro',
    title: 'Confirmação necessária',
    intro: 'Seu banco pediu uma confirmação adicional para concluir o pagamento.',
    cta: 'Confirmar pagamento',
  },
  billing_payment_reminder: {
    subject: 'Vai abandonar sua carreira de Pro Player? 🎮',
    title: 'Todo o seu progresso está em risco',
    intro:
      'Ainda não conseguimos processar o pagamento da sua assinatura. Se não for regularizado, seu acesso será pausado.',
    info: 'Atualize a forma de pagamento ou pague a fatura em aberto na página da sua assinatura.',
    cta: 'Quero continuar minha jornada',
  },
  billing_access_final_notice: {
    subject: 'Último aviso: seu acesso GamePro será pausado ⛔',
    title: 'Último aviso antes da pausa',
    intro:
      'O pagamento continua pendente e o período de carência termina na data abaixo. Depois dela, os benefícios pagos serão pausados.',
    info: 'Sua conta GamePro ID continua ativa. Assim que o pagamento for regularizado, o acesso volta automaticamente.',
    cta: 'Regularizar agora',
  },
};

const PT_PT: Table = {
  ...PT_BR,
  billing_subscription_started: {
    subject: 'A sua subscrição GamePro está ativa',
    title: 'Subscrição ativa',
    intro: 'Pagamento confirmado. O seu acesso já está disponível em todas as apps do seu plano.',
    cta: 'Ver a minha subscrição',
  },
  billing_account_created: {
    subject: 'Bem-vindo ao Passe GamePro: o seu acesso está pronto',
    title: 'Bem-vindo à GamePro',
    intro:
      'Recebemos o pagamento da sua subscrição e criámos o seu GamePro ID com este e-mail. É a sua conta única em todas as plataformas incluídas no Passe.',
    info: 'A ligação de acesso funciona uma única vez e é válida durante 24 horas. A ligação para definir a palavra-passe é válida durante 72 horas; depois disso, use “Esqueci-me da palavra-passe”. Precisa de ajuda? Escreva para support@gamepro.network.',
    cta: 'Entrar agora',
    cta2: 'Definir palavra-passe',
  },
  billing_trial_started: {
    subject: 'O seu teste grátis do Passe GamePro começou',
    title: 'Teste grátis ativado',
    intro:
      'O seu acesso a tudo o que inclui o Passe GamePro já está disponível e nada foi cobrado hoje. Na data abaixo o teste termina e a subscrição é cobrada no cartão registado.',
    info: 'Não quer continuar? Cancele antes dessa data em “A minha subscrição” e não paga nada. Avisamos por e-mail antes da cobrança.',
    cta: 'Ver a minha subscrição',
  },
  billing_trial_account_created: {
    subject: 'Bem-vindo ao Passe GamePro: o seu teste grátis começou',
    title: 'Bem-vindo à GamePro',
    intro:
      'O seu teste grátis está ativo, nada foi cobrado hoje, e criámos o seu GamePro ID com este e-mail. É a sua conta única em todas as plataformas incluídas no Passe. Na data abaixo o teste termina e a subscrição é cobrada no cartão registado.',
    info: 'Não quer continuar? Cancele antes dessa data em “A minha subscrição” e não paga nada. A ligação de acesso funciona uma única vez e é válida durante 24 horas; a ligação para definir a palavra-passe é válida durante 72 horas. Precisa de ajuda? Escreva para support@gamepro.network.',
    cta: 'Entrar agora',
    cta2: 'Definir palavra-passe',
  },
  billing_claim_subscription: {
    subject: 'Associe a sua subscrição ao seu GamePro ID',
    title: 'Confirme a associação da subscrição',
    intro:
      'Recebemos um pagamento com este e-mail, que já tem um GamePro ID. Por segurança, inicie sessão e confirme a associação.',
    info: 'Se não fez esta compra, ignore este e-mail: nada será associado sem a sua confirmação.',
    cta: 'Iniciar sessão e associar',
  },
  billing_payment_succeeded: {
    subject: 'Pagamento recebido — GamePro',
    title: 'Pagamento recebido',
    intro: 'Obrigado! O pagamento da sua subscrição foi confirmado.',
    cta: 'Ver fatura',
  },
  billing_payment_failed: {
    subject: 'Não foi possível cobrar a sua subscrição GamePro',
    title: 'Falha no pagamento',
    intro:
      'A cobrança da sua subscrição não foi aprovada. O seu acesso mantém-se durante o período de tolerância.',
    info: 'Atualize o método de pagamento para evitar a suspensão do acesso.',
    cta: 'Atualizar pagamento',
  },
  billing_access_suspended: {
    subject: 'Acesso da sua subscrição GamePro suspenso',
    title: 'Acesso suspenso',
    intro:
      'Não recebemos o pagamento e o período de tolerância terminou. Os benefícios pagos foram suspensos; a sua conta GamePro ID continua ativa.',
    info: 'Assim que o pagamento for regularizado, o acesso volta automaticamente.',
    cta: 'Regularizar pagamento',
  },
  billing_access_restored: {
    subject: 'Acesso GamePro restabelecido',
    title: 'Acesso restabelecido',
    intro: 'Está tudo certo com a sua subscrição. O acesso às apps do seu plano foi restabelecido.',
    cta: 'Ver a minha subscrição',
  },
  billing_subscription_canceled: {
    subject: 'A sua subscrição GamePro terminou',
    title: 'Subscrição terminada',
    intro:
      'A sua subscrição terminou e os benefícios pagos foram removidos. A sua conta GamePro ID continua ativa.',
    info: 'Pode subscrever novamente quando quiser.',
    cta: 'Ver planos',
  },
  billing_cancellation_scheduled: {
    subject: 'Cancelamento agendado — GamePro',
    title: 'Cancelamento agendado',
    intro: 'A sua subscrição não será renovada. Mantém o acesso até ao fim do período já pago.',
    cta: 'Manter subscrição',
  },
  billing_cancellation_reverted: {
    subject: 'A sua subscrição GamePro continua ativa',
    title: 'Cancelamento anulado',
    intro: 'A sua subscrição voltará a ser renovada normalmente.',
    cta: 'Ver a minha subscrição',
  },
  billing_plan_changed: {
    subject: 'O seu plano GamePro foi alterado',
    title: 'Plano alterado',
    intro:
      'A alteração do seu plano foi aplicada. Os valores proporcionais aparecem na próxima fatura.',
    cta: 'Ver a minha subscrição',
  },
  billing_renewal_upcoming: {
    subject: 'A sua subscrição GamePro será renovada em breve',
    title: 'Renovação em breve',
    intro: 'A sua subscrição será renovada automaticamente na data abaixo.',
    info: 'Para alterar ou cancelar, aceda à área da subscrição antes da renovação.',
    cta: 'Gerir subscrição',
  },
  billing_trial_will_end: {
    subject: 'O seu período experimental GamePro está a terminar',
    title: 'Fim do período experimental',
    intro:
      'O seu teste termina na data abaixo e a subscrição será cobrada automaticamente no cartão registado.',
    info: 'Não quer continuar? Cancele antes dessa data em “A minha subscrição” e não paga nada.',
    cta: 'Gerir subscrição',
  },
  billing_refund_issued: {
    subject: 'Reembolso processado — GamePro',
    title: 'Reembolso processado',
    intro: 'Processámos um reembolso. O prazo para aparecer no extrato depende do seu banco.',
  },
  billing_dispute_access_paused: {
    subject: 'Acesso GamePro em pausa por contestação de pagamento',
    title: 'Acesso em pausa',
    intro:
      'Recebemos uma contestação de um pagamento desta subscrição. Enquanto estiver em análise, os benefícios deste plano ficam em pausa. Outros produtos não são afetados.',
    info: 'Se a contestação não foi feita por si, responda a este e-mail ou contacte o suporte.',
  },
  billing_dispute_access_restored: {
    subject: 'Acesso GamePro restabelecido',
    title: 'Contestação resolvida',
    intro: 'A contestação foi resolvida e o acesso aos benefícios do seu plano foi restabelecido.',
    cta: 'Ver a minha subscrição',
  },
  billing_migration_welcome: {
    subject: 'A sua subscrição está agora no GamePro ID',
    title: 'Bem-vindo ao GamePro ID',
    intro:
      'A sua subscrição continua igual, com as mesmas datas e valores. Agora é gerida pelo GamePro ID, a sua conta única para todas as apps GamePro.',
    info: 'Nada muda na cobrança. Defina uma palavra-passe para aceder à área da subscrição.',
    cta: 'Aceder ao meu GamePro ID',
  },
  billing_payment_action_required: {
    subject: 'Confirme o pagamento da sua subscrição GamePro',
    title: 'Confirmação necessária',
    intro: 'O seu banco pediu uma confirmação adicional para concluir o pagamento.',
    cta: 'Confirmar pagamento',
  },
  billing_payment_reminder: {
    subject: 'Vai abandonar a sua carreira de Pro Player? 🎮',
    title: 'Todo o seu progresso está em risco',
    intro:
      'Ainda não conseguimos processar o pagamento da sua subscrição. Se não for regularizado, o seu acesso será pausado.',
    info: 'Atualize o método de pagamento ou pague a fatura em aberto na página da sua subscrição.',
    cta: 'Quero continuar a minha jornada',
  },
  billing_access_final_notice: {
    subject: 'Último aviso: o seu acesso GamePro será pausado ⛔',
    title: 'Último aviso antes da pausa',
    intro:
      'O pagamento continua pendente e o período de carência termina na data abaixo. Depois dela, os benefícios pagos serão pausados.',
    info: 'A sua conta GamePro ID continua ativa. Assim que o pagamento for regularizado, o acesso volta automaticamente.',
    cta: 'Regularizar agora',
  },
};

const EN: Table = {
  billing_subscription_started: {
    subject: 'Your GamePro subscription is active',
    title: 'Subscription active',
    intro: 'Payment confirmed. You now have access to every app in your plan.',
    cta: 'View my subscription',
  },
  billing_account_created: {
    subject: 'Welcome to the GamePro Pass: your access is ready',
    title: 'Welcome to GamePro',
    intro:
      'We received your subscription payment and created your GamePro ID with this email. It is your single account for every platform included in the Pass.',
    info: 'The sign-in link works once and is valid for 24 hours. The link to set your password is valid for 72 hours; after that, use “Forgot password”. Need help? Write to support@gamepro.network.',
    cta: 'Sign in now',
    cta2: 'Set password',
  },
  billing_trial_started: {
    subject: 'Your GamePro Pass free trial has started',
    title: 'Free trial on',
    intro:
      'You now have access to everything in the GamePro Pass, and nothing was charged today. On the date below the trial ends and the subscription is charged to your card.',
    info: 'Not for you? Cancel before that date in “My subscription” and you pay nothing. We email you before the charge.',
    cta: 'View my subscription',
  },
  billing_trial_account_created: {
    subject: 'Welcome to the GamePro Pass: your free trial has started',
    title: 'Welcome to GamePro',
    intro:
      'Your free trial is on, nothing was charged today, and we created your GamePro ID with this email. It is your single account for every platform included in the Pass. On the date below the trial ends and the subscription is charged to your card.',
    info: 'Not for you? Cancel before that date in “My subscription” and you pay nothing. The sign-in link works once and is valid for 24 hours; the link to set your password is valid for 72 hours. Need help? Write to support@gamepro.network.',
    cta: 'Sign in now',
    cta2: 'Set password',
  },
  billing_claim_subscription: {
    subject: 'Link your subscription to your GamePro ID',
    title: 'Confirm the subscription link',
    intro:
      'We received a payment with this email, which already has a GamePro ID. For your security, sign in and confirm the link.',
    info: 'If you did not make this purchase, ignore this email: nothing is linked without your confirmation.',
    cta: 'Sign in and link',
  },
  billing_payment_succeeded: {
    subject: 'Payment received — GamePro',
    title: 'Payment received',
    intro: 'Thank you! Your subscription payment was confirmed.',
    cta: 'View invoice',
  },
  billing_payment_failed: {
    subject: 'We could not charge your GamePro subscription',
    title: 'Payment failed',
    intro: 'Your subscription payment was declined. Your access continues during the grace period.',
    info: 'Update your payment method to avoid losing access.',
    cta: 'Update payment',
  },
  billing_access_suspended: {
    subject: 'Your GamePro subscription access is suspended',
    title: 'Access suspended',
    intro:
      'We did not receive the payment and the grace period has ended. Paid benefits are suspended; your GamePro ID remains active.',
    info: 'As soon as the payment is settled, access returns automatically.',
    cta: 'Settle payment',
  },
  billing_access_restored: {
    subject: 'GamePro access restored',
    title: 'Access restored',
    intro: 'Your subscription is in good standing. Access to the apps in your plan is restored.',
    cta: 'View my subscription',
  },
  billing_subscription_canceled: {
    subject: 'Your GamePro subscription has ended',
    title: 'Subscription ended',
    intro:
      'Your subscription has ended and paid benefits were removed. Your GamePro ID remains active.',
    info: 'You can subscribe again at any time.',
    cta: 'See plans',
  },
  billing_cancellation_scheduled: {
    subject: 'Cancellation scheduled — GamePro',
    title: 'Cancellation scheduled',
    intro: 'Your subscription will not renew. You keep access until the end of the paid period.',
    cta: 'Keep subscription',
  },
  billing_cancellation_reverted: {
    subject: 'Your GamePro subscription stays active',
    title: 'Cancellation undone',
    intro: 'Your subscription will renew as usual.',
    cta: 'View my subscription',
  },
  billing_plan_changed: {
    subject: 'Your GamePro plan was changed',
    title: 'Plan changed',
    intro: 'Your plan change was applied. Prorated amounts appear on your next invoice.',
    cta: 'View my subscription',
  },
  billing_renewal_upcoming: {
    subject: 'Your GamePro subscription renews soon',
    title: 'Renewal coming up',
    intro: 'Your subscription renews automatically on the date below.',
    info: 'To change or cancel, visit your subscription page before the renewal.',
    cta: 'Manage subscription',
  },
  billing_trial_will_end: {
    subject: 'Your GamePro trial is ending',
    title: 'Trial ending',
    intro:
      'Your trial ends on the date below and the subscription will be charged to your card automatically.',
    info: 'Not for you? Cancel before that date in “My subscription” and you pay nothing.',
    cta: 'Manage subscription',
  },
  billing_refund_issued: {
    subject: 'Refund processed — GamePro',
    title: 'Refund processed',
    intro: 'We processed a refund for you. How long it takes to show up depends on your bank.',
  },
  billing_dispute_access_paused: {
    subject: 'GamePro access paused due to a payment dispute',
    title: 'Access paused',
    intro:
      'We received a dispute for a payment of this subscription. While it is under review, this plan’s benefits are paused. Other products are not affected.',
    info: 'If you did not open this dispute, reply to this email or contact support.',
  },
  billing_dispute_access_restored: {
    subject: 'GamePro access restored',
    title: 'Dispute resolved',
    intro: 'The dispute was resolved and access to your plan’s benefits is restored.',
    cta: 'View my subscription',
  },
  billing_admin_dispute_alert: {
    subject: '[GamePro Admin] New payment dispute',
    title: 'Dispute opened',
    intro:
      'A dispute was opened. Paid entitlements of the affected subscription are suspended until review.',
    cta: 'Open in Admin',
  },
  billing_admin_dead_letter: {
    subject: '[GamePro Admin] Stripe event permanently failed',
    title: 'Event in dead-letter',
    intro: 'A Stripe event failed every attempt and needs review.',
    cta: 'Open in Admin',
  },
  billing_migration_welcome: {
    subject: 'Your subscription now lives in GamePro ID',
    title: 'Welcome to GamePro ID',
    intro:
      'Your subscription stays the same, with the same dates and amounts. It is now managed by GamePro ID, your single account for every GamePro app.',
    info: 'Nothing changes in billing. Set a password to access your subscription page.',
    cta: 'Open my GamePro ID',
  },
  billing_payment_action_required: {
    subject: 'Confirm your GamePro subscription payment',
    title: 'Confirmation required',
    intro: 'Your bank asked for an extra confirmation to complete the payment.',
    cta: 'Confirm payment',
  },
  billing_payment_reminder: {
    subject: 'Giving up on your Pro Player career? 🎮',
    title: 'All your progress is at risk',
    intro:
      'We still could not process your subscription payment. If it is not resolved, your access will be paused.',
    info: 'Update your payment method or pay the open invoice on your subscription page.',
    cta: 'I want to keep going',
  },
  billing_access_final_notice: {
    subject: 'Final notice: your GamePro access will be paused ⛔',
    title: 'Final notice before the pause',
    intro:
      'Your payment is still pending and the grace period ends on the date below. After that, your paid benefits will be paused.',
    info: 'Your GamePro ID account stays active. As soon as the payment goes through, access comes back automatically.',
    cta: 'Fix it now',
  },
};

const ES: Table = {
  billing_subscription_started: {
    subject: 'Tu suscripción GamePro está activa',
    title: 'Suscripción activa',
    intro: 'Pago confirmado. Ya tienes acceso a todas las apps de tu plan.',
    cta: 'Ver mi suscripción',
  },
  billing_account_created: {
    subject: 'Bienvenido al Pase GamePro: tu acceso está listo',
    title: 'Bienvenido a GamePro',
    intro:
      'Recibimos el pago de tu suscripción y creamos tu GamePro ID con este correo. Es tu cuenta única en todas las plataformas incluidas en el Pase.',
    info: 'El enlace de acceso funciona una sola vez y es válido durante 24 horas. El enlace para definir la contraseña es válido durante 72 horas; después, usa “Olvidé mi contraseña”. ¿Necesitas ayuda? Escribe a support@gamepro.network.',
    cta: 'Entrar ahora',
    cta2: 'Definir contraseña',
  },
  billing_trial_started: {
    subject: 'Tu prueba gratis del Pase GamePro empezó',
    title: 'Prueba gratis activada',
    intro:
      'Ya tienes acceso a todo el Pase GamePro y hoy no se cobró nada. En la fecha de abajo termina la prueba y la suscripción se cobra en la tarjeta registrada.',
    info: '¿No quieres seguir? Cancela antes de esa fecha en “Mi suscripción” y no pagas nada. Te avisamos por correo antes del cobro.',
    cta: 'Ver mi suscripción',
  },
  billing_trial_account_created: {
    subject: 'Bienvenido al Pase GamePro: tu prueba gratis empezó',
    title: 'Bienvenido a GamePro',
    intro:
      'Tu prueba gratis está activa, hoy no se cobró nada, y creamos tu GamePro ID con este correo. Es tu cuenta única en todas las plataformas incluidas en el Pase. En la fecha de abajo termina la prueba y la suscripción se cobra en la tarjeta registrada.',
    info: '¿No quieres seguir? Cancela antes de esa fecha en “Mi suscripción” y no pagas nada. El enlace de acceso funciona una sola vez y es válido durante 24 horas; el enlace para definir la contraseña es válido durante 72 horas. ¿Necesitas ayuda? Escribe a support@gamepro.network.',
    cta: 'Entrar ahora',
    cta2: 'Definir contraseña',
  },
  billing_claim_subscription: {
    subject: 'Vincula tu suscripción a tu GamePro ID',
    title: 'Confirma la vinculación de la suscripción',
    intro:
      'Recibimos un pago con este correo, que ya tiene un GamePro ID. Por seguridad, inicia sesión y confirma la vinculación.',
    info: 'Si no hiciste esta compra, ignora este correo: no se vinculará nada sin tu confirmación.',
    cta: 'Iniciar sesión y vincular',
  },
  billing_payment_succeeded: {
    subject: 'Pago recibido — GamePro',
    title: 'Pago recibido',
    intro: '¡Gracias! Se confirmó el pago de tu suscripción.',
    cta: 'Ver factura',
  },
  billing_payment_failed: {
    subject: 'No pudimos cobrar tu suscripción GamePro',
    title: 'Pago fallido',
    intro:
      'El cobro de tu suscripción fue rechazado. Tu acceso continúa durante el periodo de gracia.',
    info: 'Actualiza tu método de pago para evitar la suspensión del acceso.',
    cta: 'Actualizar pago',
  },
  billing_access_suspended: {
    subject: 'Acceso de tu suscripción GamePro suspendido',
    title: 'Acceso suspendido',
    intro:
      'No recibimos el pago y terminó el periodo de gracia. Los beneficios de pago se suspendieron; tu GamePro ID sigue activo.',
    info: 'En cuanto se regularice el pago, el acceso vuelve automáticamente.',
    cta: 'Regularizar pago',
  },
  billing_access_restored: {
    subject: 'Acceso GamePro restablecido',
    title: 'Acceso restablecido',
    intro: 'Tu suscripción está al día. Se restableció el acceso a las apps de tu plan.',
    cta: 'Ver mi suscripción',
  },
  billing_subscription_canceled: {
    subject: 'Tu suscripción GamePro terminó',
    title: 'Suscripción finalizada',
    intro:
      'Tu suscripción terminó y se retiraron los beneficios de pago. Tu GamePro ID sigue activo.',
    info: 'Puedes volver a suscribirte cuando quieras.',
    cta: 'Ver planes',
  },
  billing_cancellation_scheduled: {
    subject: 'Cancelación programada — GamePro',
    title: 'Cancelación programada',
    intro: 'Tu suscripción no se renovará. Mantienes el acceso hasta el final del periodo pagado.',
    cta: 'Mantener suscripción',
  },
  billing_cancellation_reverted: {
    subject: 'Tu suscripción GamePro sigue activa',
    title: 'Cancelación deshecha',
    intro: 'Tu suscripción se renovará con normalidad.',
    cta: 'Ver mi suscripción',
  },
  billing_plan_changed: {
    subject: 'Tu plan GamePro cambió',
    title: 'Plan modificado',
    intro:
      'Se aplicó el cambio de tu plan. Los importes prorrateados aparecen en la próxima factura.',
    cta: 'Ver mi suscripción',
  },
  billing_renewal_upcoming: {
    subject: 'Tu suscripción GamePro se renovará pronto',
    title: 'Renovación próxima',
    intro: 'Tu suscripción se renovará automáticamente en la fecha indicada abajo.',
    info: 'Para cambiar o cancelar, entra en la página de tu suscripción antes de la renovación.',
    cta: 'Gestionar suscripción',
  },
  billing_trial_will_end: {
    subject: 'Tu periodo de prueba GamePro está terminando',
    title: 'Fin del periodo de prueba',
    intro:
      'Tu prueba termina en la fecha de abajo y la suscripción se cobrará automáticamente en la tarjeta registrada.',
    info: '¿No quieres seguir? Cancela antes de esa fecha en “Mi suscripción” y no pagas nada.',
    cta: 'Gestionar suscripción',
  },
  billing_refund_issued: {
    subject: 'Reembolso procesado — GamePro',
    title: 'Reembolso procesado',
    intro: 'Procesamos un reembolso. El plazo para verlo en tu extracto depende de tu banco.',
  },
  billing_dispute_access_paused: {
    subject: 'Acceso GamePro en pausa por una disputa de pago',
    title: 'Acceso en pausa',
    intro:
      'Recibimos una disputa sobre un pago de esta suscripción. Mientras se revisa, los beneficios de este plan quedan en pausa. Otros productos no se ven afectados.',
    info: 'Si no abriste esta disputa, responde a este correo o contacta con soporte.',
  },
  billing_dispute_access_restored: {
    subject: 'Acceso GamePro restablecido',
    title: 'Disputa resuelta',
    intro: 'La disputa se resolvió y se restableció el acceso a los beneficios de tu plan.',
    cta: 'Ver mi suscripción',
  },
  billing_admin_dispute_alert: {
    subject: '[GamePro Admin] Nueva disputa de pago',
    title: 'Disputa abierta',
    intro:
      'Se abrió una disputa. Los derechos de pago de la suscripción afectada quedan suspendidos hasta la revisión.',
    cta: 'Abrir en Admin',
  },
  billing_admin_dead_letter: {
    subject: '[GamePro Admin] Evento de Stripe con fallo definitivo',
    title: 'Evento en dead-letter',
    intro: 'Un evento de Stripe falló en todos los intentos y necesita revisión.',
    cta: 'Abrir en Admin',
  },
  billing_migration_welcome: {
    subject: 'Tu suscripción ahora está en GamePro ID',
    title: 'Bienvenido a GamePro ID',
    intro:
      'Tu suscripción sigue igual, con las mismas fechas e importes. Ahora la gestiona GamePro ID, tu cuenta única para todas las apps GamePro.',
    info: 'Nada cambia en el cobro. Define una contraseña para acceder a la página de tu suscripción.',
    cta: 'Abrir mi GamePro ID',
  },
  billing_payment_action_required: {
    subject: 'Confirma el pago de tu suscripción GamePro',
    title: 'Confirmación necesaria',
    intro: 'Tu banco pidió una confirmación adicional para completar el pago.',
    cta: 'Confirmar pago',
  },
  billing_payment_reminder: {
    subject: '¿Vas a abandonar tu carrera de Pro Player? 🎮',
    title: 'Todo tu progreso está en riesgo',
    intro:
      'Todavía no pudimos procesar el pago de tu suscripción. Si no se regulariza, tu acceso será pausado.',
    info: 'Actualiza tu método de pago o paga la factura pendiente en la página de tu suscripción.',
    cta: 'Quiero seguir mi camino',
  },
  billing_access_final_notice: {
    subject: 'Último aviso: tu acceso a GamePro será pausado ⛔',
    title: 'Último aviso antes de la pausa',
    intro:
      'El pago sigue pendiente y el período de gracia termina en la fecha indicada. Después, los beneficios de pago serán pausados.',
    info: 'Tu cuenta GamePro ID sigue activa. En cuanto se regularice el pago, el acceso vuelve automáticamente.',
    cta: 'Regularizar ahora',
  },
};

const FR: Table = {
  billing_subscription_started: {
    subject: 'Votre abonnement GamePro est actif',
    title: 'Abonnement actif',
    intro:
      'Paiement confirmé. Vous avez désormais accès à toutes les applications de votre formule.',
    cta: 'Voir mon abonnement',
  },
  billing_account_created: {
    subject: 'Bienvenue dans le Pass GamePro : votre accès est prêt',
    title: 'Bienvenue chez GamePro',
    intro:
      'Nous avons reçu le paiement de votre abonnement et créé votre GamePro ID avec cette adresse. C’est votre compte unique pour toutes les plateformes incluses dans le Pass.',
    info: 'Le lien de connexion fonctionne une seule fois et reste valable 24 heures. Le lien pour définir votre mot de passe est valable 72 heures ; ensuite, utilisez « Mot de passe oublié ». Besoin d’aide ? Écrivez à support@gamepro.network.',
    cta: 'Se connecter maintenant',
    cta2: 'Définir le mot de passe',
  },
  billing_trial_started: {
    subject: 'Votre essai gratuit du Pass GamePro a commencé',
    title: 'Essai gratuit activé',
    intro:
      'Vous avez accès à tout le Pass GamePro et rien n’a été débité aujourd’hui. À la date ci-dessous, l’essai se termine et l’abonnement est débité sur votre carte.',
    info: 'Vous ne voulez pas continuer ? Résiliez avant cette date dans « Mon abonnement » et vous ne payez rien. Nous vous prévenons par e-mail avant le prélèvement.',
    cta: 'Voir mon abonnement',
  },
  billing_trial_account_created: {
    subject: 'Bienvenue dans le Pass GamePro : votre essai gratuit a commencé',
    title: 'Bienvenue chez GamePro',
    intro:
      'Votre essai gratuit est actif, rien n’a été débité aujourd’hui, et nous avons créé votre GamePro ID avec cette adresse. C’est votre compte unique pour toutes les plateformes incluses dans le Pass. À la date ci-dessous, l’essai se termine et l’abonnement est débité sur votre carte.',
    info: 'Vous ne voulez pas continuer ? Résiliez avant cette date dans « Mon abonnement » et vous ne payez rien. Le lien de connexion fonctionne une seule fois et reste valable 24 heures ; le lien pour définir votre mot de passe est valable 72 heures. Besoin d’aide ? Écrivez à support@gamepro.network.',
    cta: 'Se connecter',
    cta2: 'Définir le mot de passe',
  },
  billing_claim_subscription: {
    subject: 'Associez votre abonnement à votre GamePro ID',
    title: 'Confirmez l’association de l’abonnement',
    intro:
      'Nous avons reçu un paiement avec cette adresse, qui possède déjà un GamePro ID. Par sécurité, connectez-vous et confirmez l’association.',
    info: 'Si vous n’êtes pas à l’origine de cet achat, ignorez cet e-mail : rien ne sera associé sans votre confirmation.',
    cta: 'Se connecter et associer',
  },
  billing_payment_succeeded: {
    subject: 'Paiement reçu — GamePro',
    title: 'Paiement reçu',
    intro: 'Merci ! Le paiement de votre abonnement a été confirmé.',
    cta: 'Voir la facture',
  },
  billing_payment_failed: {
    subject: 'Nous n’avons pas pu prélever votre abonnement GamePro',
    title: 'Échec du paiement',
    intro:
      'Le paiement de votre abonnement a été refusé. Votre accès est maintenu pendant la période de grâce.',
    info: 'Mettez à jour votre moyen de paiement pour éviter la suspension de l’accès.',
    cta: 'Mettre à jour le paiement',
  },
  billing_access_suspended: {
    subject: 'Accès à votre abonnement GamePro suspendu',
    title: 'Accès suspendu',
    intro:
      'Nous n’avons pas reçu le paiement et la période de grâce est terminée. Les avantages payants sont suspendus ; votre GamePro ID reste actif.',
    info: 'Dès que le paiement est régularisé, l’accès revient automatiquement.',
    cta: 'Régulariser le paiement',
  },
  billing_access_restored: {
    subject: 'Accès GamePro rétabli',
    title: 'Accès rétabli',
    intro: 'Votre abonnement est à jour. L’accès aux applications de votre formule est rétabli.',
    cta: 'Voir mon abonnement',
  },
  billing_subscription_canceled: {
    subject: 'Votre abonnement GamePro est terminé',
    title: 'Abonnement terminé',
    intro:
      'Votre abonnement est terminé et les avantages payants ont été retirés. Votre GamePro ID reste actif.',
    info: 'Vous pouvez vous réabonner à tout moment.',
    cta: 'Voir les formules',
  },
  billing_cancellation_scheduled: {
    subject: 'Résiliation programmée — GamePro',
    title: 'Résiliation programmée',
    intro:
      'Votre abonnement ne sera pas renouvelé. Vous gardez l’accès jusqu’à la fin de la période payée.',
    cta: 'Garder l’abonnement',
  },
  billing_cancellation_reverted: {
    subject: 'Votre abonnement GamePro reste actif',
    title: 'Résiliation annulée',
    intro: 'Votre abonnement sera renouvelé normalement.',
    cta: 'Voir mon abonnement',
  },
  billing_plan_changed: {
    subject: 'Votre formule GamePro a été modifiée',
    title: 'Formule modifiée',
    intro:
      'Le changement de formule a été appliqué. Les montants au prorata apparaissent sur la prochaine facture.',
    cta: 'Voir mon abonnement',
  },
  billing_renewal_upcoming: {
    subject: 'Votre abonnement GamePro sera bientôt renouvelé',
    title: 'Renouvellement à venir',
    intro: 'Votre abonnement sera renouvelé automatiquement à la date ci-dessous.',
    info: 'Pour modifier ou résilier, rendez-vous sur la page de votre abonnement avant le renouvellement.',
    cta: 'Gérer l’abonnement',
  },
  billing_trial_will_end: {
    subject: 'Votre essai GamePro se termine',
    title: 'Fin de l’essai',
    intro:
      'Votre essai se termine à la date ci-dessous et l’abonnement sera débité automatiquement sur votre carte.',
    info: 'Vous ne voulez pas continuer ? Résiliez avant cette date dans « Mon abonnement » et vous ne payez rien.',
    cta: 'Gérer l’abonnement',
  },
  billing_refund_issued: {
    subject: 'Remboursement effectué — GamePro',
    title: 'Remboursement effectué',
    intro:
      'Nous avons effectué un remboursement. Le délai d’apparition sur votre relevé dépend de votre banque.',
  },
  billing_dispute_access_paused: {
    subject: 'Accès GamePro suspendu suite à une contestation de paiement',
    title: 'Accès suspendu',
    intro:
      'Nous avons reçu une contestation pour un paiement de cet abonnement. Pendant son examen, les avantages de cette formule sont suspendus. Les autres produits ne sont pas concernés.',
    info: 'Si vous n’êtes pas à l’origine de cette contestation, répondez à cet e-mail ou contactez le support.',
  },
  billing_dispute_access_restored: {
    subject: 'Accès GamePro rétabli',
    title: 'Contestation résolue',
    intro: 'La contestation a été résolue et l’accès aux avantages de votre formule est rétabli.',
    cta: 'Voir mon abonnement',
  },
  billing_admin_dispute_alert: {
    subject: '[GamePro Admin] Nouvelle contestation de paiement',
    title: 'Contestation ouverte',
    intro:
      'Une contestation a été ouverte. Les droits payants de l’abonnement concerné sont suspendus jusqu’à la revue.',
    cta: 'Ouvrir dans l’Admin',
  },
  billing_admin_dead_letter: {
    subject: '[GamePro Admin] Événement Stripe en échec définitif',
    title: 'Événement en dead-letter',
    intro: 'Un événement Stripe a échoué à chaque tentative et doit être examiné.',
    cta: 'Ouvrir dans l’Admin',
  },
  billing_migration_welcome: {
    subject: 'Votre abonnement est désormais dans GamePro ID',
    title: 'Bienvenue dans GamePro ID',
    intro:
      'Votre abonnement reste identique, avec les mêmes dates et montants. Il est désormais géré par GamePro ID, votre compte unique pour toutes les applications GamePro.',
    info: 'Rien ne change dans la facturation. Définissez un mot de passe pour accéder à la page de votre abonnement.',
    cta: 'Ouvrir mon GamePro ID',
  },
  billing_payment_action_required: {
    subject: 'Confirmez le paiement de votre abonnement GamePro',
    title: 'Confirmation requise',
    intro: 'Votre banque a demandé une confirmation supplémentaire pour finaliser le paiement.',
    cta: 'Confirmer le paiement',
  },
  billing_payment_reminder: {
    subject: 'Vous abandonnez votre carrière de Pro Player ? 🎮',
    title: 'Toute votre progression est en jeu',
    intro:
      'Nous n’avons toujours pas pu traiter le paiement de votre abonnement. S’il n’est pas régularisé, votre accès sera suspendu.',
    info: 'Mettez à jour votre moyen de paiement ou réglez la facture en attente sur la page de votre abonnement.',
    cta: 'Je veux continuer',
  },
  billing_access_final_notice: {
    subject: 'Dernier rappel : votre accès GamePro va être suspendu ⛔',
    title: 'Dernier rappel avant la suspension',
    intro:
      'Le paiement est toujours en attente et la période de grâce se termine à la date ci-dessous. Ensuite, les avantages payants seront suspendus.',
    info: 'Votre compte GamePro ID reste actif. Dès que le paiement est régularisé, l’accès revient automatiquement.',
    cta: 'Régulariser maintenant',
  },
};

const COPY: Record<Locale, Table> = { 'pt-BR': PT_BR, 'pt-PT': PT_PT, en: EN, es: ES, fr: FR };

const TONE: Partial<Record<BillingTemplate, NoticeTone>> = {
  billing_payment_failed: 'warning',
  billing_payment_reminder: 'warning',
  billing_access_final_notice: 'danger',
  billing_access_suspended: 'danger',
  billing_dispute_access_paused: 'warning',
  billing_claim_subscription: 'warning',
  billing_account_created: 'warning',
  billing_trial_account_created: 'warning',
  billing_admin_dispute_alert: 'danger',
  billing_admin_dead_letter: 'danger',
};

export function isBillingTemplate(name: string): name is BillingTemplate {
  return (BILLING_TEMPLATES as readonly string[]).includes(name);
}

export function renderBillingEmail(
  name: BillingTemplate,
  locale: Locale,
  vars: BillingEmailVars,
): RenderedEmail {
  const copy = COPY[locale][name];
  const c = COMMON[locale];
  const intro = vars.name ? `${c.greeting}, ${vars.name}. ${copy.intro}` : copy.intro;
  const rows = [
    vars.plan ? { label: c.plan, value: vars.plan } : null,
    vars.amount ? { label: c.amount, value: vars.amount } : null,
    vars.date ? { label: c.date, value: vars.date } : null,
    vars.graceUntil ? { label: c.grace, value: vars.graceUntil } : null,
    vars.platforms ? { label: c.platforms, value: vars.platforms } : null,
    vars.reference ? { label: c.reference, value: vars.reference } : null,
  ].filter((r): r is { label: string; value: string } => r !== null);
  const url = vars.url && /^https?:\/\//.test(vars.url) ? vars.url : undefined;
  const url2 =
    vars.secondaryUrl && /^https?:\/\//.test(vars.secondaryUrl) ? vars.secondaryUrl : undefined;
  const body = [
    heading(copy.title),
    paragraph(intro),
    rows.length ? detailList(rows) : '',
    copy.cta && url ? `${button(copy.cta, url)}${fallbackLink(c.fallback, url)}` : '',
    copy.cta2 && url2 ? `${button(copy.cta2, url2)}${fallbackLink(c.fallback, url2)}` : '',
    copy.info ? notice(copy.info, TONE[name] ?? 'info') : '',
    divider(),
    muted(c.footer),
  ]
    .filter(Boolean)
    .join('\n');
  return {
    subject: copy.subject,
    html: renderEmailLayout({
      subject: copy.subject,
      preheader: copy.intro,
      body,
      footerNote: c.footer,
      lang: locale,
    }),
    text: [
      copy.title,
      intro,
      rows.map((r) => `${r.label}: ${r.value}`).join('\n'),
      copy.cta && url ? `${copy.cta}: ${url}` : '',
      copy.cta2 && url2 ? `${copy.cta2}: ${url2}` : '',
      copy.info ?? '',
      c.footer,
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

/** Valor em unidade mínima → texto na moeda e no idioma (ex.: 1990 brl → R$ 19,90). */
export function formatMoney(amountMinor: number, currency: string, locale: Locale): string {
  const fmt = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currency.toUpperCase(),
  });
  const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
  return fmt.format(amountMinor / 10 ** digits);
}
