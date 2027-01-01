import type { Locale } from '../identity/users.js';

const ptBR = {
  cycle: 'Ciclo',
  memberSince: 'Assinante desde',
  nextCharge: 'Próxima cobrança',
  market: 'Região',
  save: 'economize',
  pastDueTitle: 'Pagamento pendente',
  pastDueBody:
    'Não conseguimos cobrar sua assinatura. Atualize a forma de pagamento ou pague a fatura em aberto para manter o acesso.',
  suspendedBody:
    'Seu acesso está pausado por falta de pagamento. Regularize e ele volta na hora, com todo o seu progresso.',
  cancelingBody:
    'Sua assinatura não será renovada. Você mantém o acesso até a data de término. Mudou de ideia? Reative com um clique.',
  endedBody:
    'Assinatura encerrada. Sua conta continua ativa e você pode assinar de novo quando quiser.',
  updatePayment: 'Atualizar forma de pagamento',
  payInvoice: 'Pagar fatura em aberto',
  changePlan: 'Trocar plano (mensal ↔ anual)',
  cancelSub: 'Cancelar assinatura',
  cancelHint: 'Sem multa e sem fidelidade: o acesso continua até o fim do período já pago.',
  reactivate: 'Reativar assinatura',
  reactivated: 'Assinatura reativada: a renovação automática está ligada de novo.',
  actionFailed: 'Não foi possível concluir agora. Tente de novo em instantes.',
  portal: 'Portal de cobrança (cartões, faturas e dados fiscais)',
  invoicePdf: 'PDF',
  invPaid: 'Paga',
  invOpen: 'Em aberto',
  invVoid: 'Anulada',
  invUncollectible: 'Não cobrada',
  entAll: 'Acesso completo',
  entBonus: 'Conteúdo bônus (plano anual)',
  helpTitle: 'Perguntas frequentes',
  helpCancel:
    'Posso cancelar quando quiser? Sim. O cancelamento vale para a próxima renovação e o acesso continua até o fim do período pago.',
  helpFail:
    'E se o pagamento falhar? Você tem um período de carência com o acesso liberado e recebe avisos por e-mail. Basta atualizar o cartão.',
  helpSwitch:
    'Posso mudar para o anual? Sim, em “Trocar plano”. A Stripe mostra o valor exato antes de confirmar. Conteúdo bônus é exclusivo do anual.',
  helpSecurity: 'Os dados do cartão ficam só na Stripe; o GamePro nunca vê nem guarda o número.',
  nav: 'Assinatura',
  title: 'Minha assinatura',
  stTrial: 'Teste grátis',
  trialUntil: 'Teste grátis até',
  checkoutTrial:
    'Teste grátis ativado. Nada foi cobrado hoje; o acesso aparece aqui em poucos segundos.',
  trialCta: 'Testar {days} dias grátis',
  trialTerms:
    'Novidade: {days} dias grátis. Você cadastra o cartão hoje e só é cobrado depois de {days} dias. Avisamos por e-mail antes. Cancele antes disso e não paga nada.',
  cancelTrialHint:
    'Cancele até a data acima e você não paga nada. O acesso continua até o fim do teste.',
  none: 'Você ainda não tem assinatura ativa.',
  plans: 'Planos disponíveis',
  subscribe: 'Assinar',
  manage: 'Gerenciar pagamento e faturas',
  status: 'Situação',
  renews: 'Renova em',
  ends: 'Termina em',
  graceUntil: 'Acesso mantido até',
  access: 'Acessos liberados',
  noAccess: 'Nenhum acesso pago no momento.',
  invoices: 'Faturas',
  invoiceView: 'Ver fatura',
  amount: 'Valor',
  monthly: 'mensal',
  yearly: 'anual',
  currency: 'Moeda',
  checkoutSuccess:
    'Pagamento enviado. Assim que a Stripe confirmar, o acesso aparece aqui (pode levar alguns segundos).',
  checkoutCanceled: 'Checkout cancelado. Nada foi cobrado.',
  alreadySubscribed: 'Você já tem esse plano. Use “Gerenciar” para trocar ou cancelar.',
  unavailable: 'Assinaturas indisponíveis no momento. Tente mais tarde.',
  invalidPlan: 'Plano inválido.',
  claimTitle: 'Vincular assinatura',
  claimDone: 'Assinatura vinculada ao seu GamePro ID.',
  claimPendingLead:
    'Encontramos uma assinatura paga com o seu e-mail verificado. Confirme para vinculá-la ao seu GamePro ID.',
  claimInvalid: 'Este link é inválido, expirou ou pertence a outra conta.',
  claimSignIn: 'Entre com a conta que recebeu este link e abra-o novamente.',
  disputeHold: 'Acesso pausado por contestação de pagamento.',
  stActive: 'Ativa',
  stGrace: 'Pagamento pendente (carência)',
  stSuspended: 'Suspensa',
  stEnded: 'Encerrada',
  stNone: 'Aguardando pagamento',
  stCanceling: 'Cancelamento agendado',
  guestLead: 'Assine com seu e-mail. Se ainda não tiver GamePro ID, criamos um após o pagamento.',
  signInToSubscribe: 'Já tenho GamePro ID — entrar',
  priceForRegion: 'Preço para a sua região',
  otherMarkets: 'Outros países e moedas',
};
type BillingMessages = typeof ptBR;
export type BillingKey = keyof BillingMessages;

const ptPT: BillingMessages = {
  ...ptBR,
  memberSince: 'Subscritor desde',
  pastDueBody:
    'Não conseguimos cobrar a sua subscrição. Atualize o método de pagamento ou pague a fatura em aberto para manter o acesso.',
  suspendedBody:
    'O seu acesso está pausado por falta de pagamento. Regularize e ele volta de imediato, com todo o seu progresso.',
  cancelingBody:
    'A sua subscrição não será renovada. Mantém o acesso até à data de fim. Mudou de ideias? Reative com um clique.',
  endedBody:
    'Subscrição terminada. A sua conta continua ativa e pode subscrever de novo quando quiser.',
  updatePayment: 'Atualizar método de pagamento',
  cancelSub: 'Cancelar subscrição',
  cancelHint: 'Sem penalização nem fidelização: o acesso continua até ao fim do período já pago.',
  reactivate: 'Reativar subscrição',
  reactivated: 'Subscrição reativada: a renovação automática está ligada de novo.',
  portal: 'Portal de faturação (cartões, faturas e dados fiscais)',
  helpCancel:
    'Posso cancelar quando quiser? Sim. O cancelamento vale para a próxima renovação e o acesso continua até ao fim do período pago.',
  helpFail:
    'E se o pagamento falhar? Tem um período de tolerância com o acesso ativo e recebe avisos por e-mail. Basta atualizar o cartão.',
  helpSwitch:
    'Posso mudar para o anual? Sim, em “Trocar plano”. A Stripe mostra o valor exato antes de confirmar. O conteúdo bónus é exclusivo do anual.',
  entBonus: 'Conteúdo bónus (plano anual)',
  nav: 'Subscrição',
  title: 'A minha subscrição',
  stTrial: 'Teste grátis',
  trialUntil: 'Teste grátis até',
  checkoutTrial:
    'Teste grátis ativado. Nada foi cobrado hoje; o acesso aparece aqui em poucos segundos.',
  trialCta: 'Testar {days} dias grátis',
  trialTerms:
    'Novidade: {days} dias grátis. Regista o cartão hoje e só é cobrado depois de {days} dias. Avisamos por e-mail antes. Cancele antes disso e não paga nada.',
  cancelTrialHint:
    'Cancele até à data acima e não paga nada. O acesso continua até ao fim do teste.',
  none: 'Ainda não tem uma subscrição ativa.',
  subscribe: 'Subscrever',
  manage: 'Gerir pagamento e faturas',
  renews: 'Renova a',
  ends: 'Termina a',
  checkoutSuccess:
    'Pagamento enviado. Assim que a Stripe confirmar, o acesso aparece aqui (pode demorar alguns segundos).',
  alreadySubscribed: 'Já tem este plano. Use “Gerir” para mudar ou cancelar.',
  unavailable: 'Subscrições indisponíveis de momento. Tente mais tarde.',
  claimTitle: 'Associar subscrição',
  claimDone: 'Subscrição associada ao seu GamePro ID.',
  claimPendingLead:
    'Encontrámos uma subscrição paga com o seu e-mail verificado. Confirme para a associar ao seu GamePro ID.',
  claimInvalid: 'Esta ligação é inválida, expirou ou pertence a outra conta.',
  claimSignIn: 'Inicie sessão com a conta que recebeu esta ligação e abra-a novamente.',
  stGrace: 'Pagamento pendente (tolerância)',
  guestLead:
    'Subscreva com o seu e-mail. Se ainda não tiver GamePro ID, criamos um após o pagamento.',
  signInToSubscribe: 'Já tenho GamePro ID — iniciar sessão',
  priceForRegion: 'Preço para a sua região',
  otherMarkets: 'Outros países e moedas',
};

const en: BillingMessages = {
  cycle: 'Billing cycle',
  memberSince: 'Member since',
  nextCharge: 'Next charge',
  market: 'Region',
  save: 'save',
  pastDueTitle: 'Payment pending',
  pastDueBody:
    'We could not charge your subscription. Update your payment method or pay the open invoice to keep your access.',
  suspendedBody:
    'Your access is paused for non-payment. Fix it and it comes back instantly, with all your progress.',
  cancelingBody:
    'Your subscription will not renew. You keep access until the end date. Changed your mind? Reactivate in one click.',
  endedBody: 'Subscription ended. Your account stays active and you can subscribe again anytime.',
  updatePayment: 'Update payment method',
  payInvoice: 'Pay open invoice',
  changePlan: 'Change plan (monthly ↔ yearly)',
  cancelSub: 'Cancel subscription',
  cancelHint:
    'No fees, no lock-in: access continues until the end of the period you already paid for.',
  reactivate: 'Reactivate subscription',
  reactivated: 'Subscription reactivated: automatic renewal is back on.',
  actionFailed: 'We could not complete this right now. Please try again shortly.',
  portal: 'Billing portal (cards, invoices and tax details)',
  invoicePdf: 'PDF',
  invPaid: 'Paid',
  invOpen: 'Open',
  invVoid: 'Void',
  invUncollectible: 'Uncollectible',
  entAll: 'Full access',
  entBonus: 'Bonus content (yearly plan)',
  helpTitle: 'FAQ',
  helpCancel:
    'Can I cancel anytime? Yes. Cancellation applies to the next renewal and access continues until the end of the paid period.',
  helpFail:
    'What if a payment fails? You get a grace period with access kept and email reminders. Just update your card.',
  helpSwitch:
    'Can I switch to yearly? Yes, under “Change plan”. Stripe shows the exact amount before you confirm. Bonus content is yearly-only.',
  helpSecurity: 'Card details stay with Stripe; GamePro never sees or stores the card number.',
  nav: 'Subscription',
  title: 'My subscription',
  stTrial: 'Free trial',
  trialUntil: 'Free trial until',
  checkoutTrial:
    'Free trial on. Nothing was charged today; your access shows up here in a few seconds.',
  trialCta: 'Try {days} days free',
  trialTerms:
    'New: {days} days free. You add your card today and are only charged after {days} days. We email you before. Cancel before then and you pay nothing.',
  cancelTrialHint:
    'Cancel by the date above and you pay nothing. Access continues until the trial ends.',
  none: 'You do not have an active subscription yet.',
  plans: 'Available plans',
  subscribe: 'Subscribe',
  manage: 'Manage payment and invoices',
  status: 'Status',
  renews: 'Renews on',
  ends: 'Ends on',
  graceUntil: 'Access kept until',
  access: 'Unlocked access',
  noAccess: 'No paid access at the moment.',
  invoices: 'Invoices',
  invoiceView: 'View invoice',
  amount: 'Amount',
  monthly: 'monthly',
  yearly: 'yearly',
  currency: 'Currency',
  checkoutSuccess:
    'Payment submitted. As soon as Stripe confirms it, your access shows up here (it may take a few seconds).',
  checkoutCanceled: 'Checkout canceled. Nothing was charged.',
  alreadySubscribed: 'You already have this plan. Use “Manage” to change or cancel it.',
  unavailable: 'Subscriptions are unavailable right now. Please try again later.',
  invalidPlan: 'Invalid plan.',
  claimTitle: 'Link subscription',
  claimDone: 'Subscription linked to your GamePro ID.',
  claimPendingLead:
    'We found a paid subscription with your verified email. Confirm to link it to your GamePro ID.',
  claimInvalid: 'This link is invalid, expired, or belongs to another account.',
  claimSignIn: 'Sign in with the account that received this link and open it again.',
  disputeHold: 'Access paused due to a payment dispute.',
  stActive: 'Active',
  stGrace: 'Payment pending (grace period)',
  stSuspended: 'Suspended',
  stEnded: 'Ended',
  stNone: 'Awaiting payment',
  stCanceling: 'Cancellation scheduled',
  guestLead:
    'Subscribe with your email. If you do not have a GamePro ID yet, we create one after payment.',
  signInToSubscribe: 'I already have a GamePro ID — sign in',
  priceForRegion: 'Price for your region',
  otherMarkets: 'Other countries and currencies',
};

const es: BillingMessages = {
  cycle: 'Ciclo',
  memberSince: 'Suscriptor desde',
  nextCharge: 'Próximo cobro',
  market: 'Región',
  save: 'ahorra',
  pastDueTitle: 'Pago pendiente',
  pastDueBody:
    'No pudimos cobrar tu suscripción. Actualiza tu método de pago o paga la factura pendiente para mantener el acceso.',
  suspendedBody:
    'Tu acceso está en pausa por falta de pago. Regularízalo y vuelve al instante, con todo tu progreso.',
  cancelingBody:
    'Tu suscripción no se renovará. Mantienes el acceso hasta la fecha de fin. ¿Cambiaste de idea? Reactívala con un clic.',
  endedBody:
    'Suscripción finalizada. Tu cuenta sigue activa y puedes suscribirte de nuevo cuando quieras.',
  updatePayment: 'Actualizar método de pago',
  payInvoice: 'Pagar factura pendiente',
  changePlan: 'Cambiar plan (mensual ↔ anual)',
  cancelSub: 'Cancelar suscripción',
  cancelHint:
    'Sin penalización ni permanencia: el acceso sigue hasta el final del periodo ya pagado.',
  reactivate: 'Reactivar suscripción',
  reactivated: 'Suscripción reactivada: la renovación automática está activada de nuevo.',
  actionFailed: 'No se pudo completar ahora. Inténtalo de nuevo en unos instantes.',
  portal: 'Portal de facturación (tarjetas, facturas y datos fiscales)',
  invoicePdf: 'PDF',
  invPaid: 'Pagada',
  invOpen: 'Pendiente',
  invVoid: 'Anulada',
  invUncollectible: 'Incobrable',
  entAll: 'Acceso completo',
  entBonus: 'Contenido bonus (plan anual)',
  helpTitle: 'Preguntas frecuentes',
  helpCancel:
    '¿Puedo cancelar cuando quiera? Sí. La cancelación vale para la próxima renovación y el acceso sigue hasta el final del periodo pagado.',
  helpFail:
    '¿Y si falla el pago? Tienes un periodo de gracia con acceso y recibes avisos por correo. Solo actualiza tu tarjeta.',
  helpSwitch:
    '¿Puedo pasar al anual? Sí, en “Cambiar plan”. Stripe muestra el importe exacto antes de confirmar. El contenido bonus es exclusivo del anual.',
  helpSecurity:
    'Los datos de la tarjeta quedan solo en Stripe; GamePro nunca ve ni guarda el número.',
  nav: 'Suscripción',
  title: 'Mi suscripción',
  stTrial: 'Prueba gratis',
  trialUntil: 'Prueba gratis hasta',
  checkoutTrial:
    'Prueba gratis activada. Hoy no se cobró nada; el acceso aparece aquí en unos segundos.',
  trialCta: 'Probar {days} días gratis',
  trialTerms:
    'Novedad: {days} días gratis. Registras la tarjeta hoy y solo se cobra después de {days} días. Te avisamos por correo antes. Cancela antes y no pagas nada.',
  cancelTrialHint:
    'Cancela hasta la fecha de arriba y no pagas nada. El acceso sigue hasta el final de la prueba.',
  none: 'Todavía no tienes una suscripción activa.',
  plans: 'Planes disponibles',
  subscribe: 'Suscribirme',
  manage: 'Gestionar pago y facturas',
  status: 'Estado',
  renews: 'Se renueva el',
  ends: 'Termina el',
  graceUntil: 'Acceso mantenido hasta',
  access: 'Accesos habilitados',
  noAccess: 'Ningún acceso de pago por ahora.',
  invoices: 'Facturas',
  invoiceView: 'Ver factura',
  amount: 'Importe',
  monthly: 'mensual',
  yearly: 'anual',
  currency: 'Moneda',
  checkoutSuccess:
    'Pago enviado. En cuanto Stripe lo confirme, tu acceso aparecerá aquí (puede tardar unos segundos).',
  checkoutCanceled: 'Checkout cancelado. No se cobró nada.',
  alreadySubscribed: 'Ya tienes este plan. Usa “Gestionar” para cambiarlo o cancelarlo.',
  unavailable: 'Suscripciones no disponibles ahora. Inténtalo más tarde.',
  invalidPlan: 'Plan no válido.',
  claimTitle: 'Vincular suscripción',
  claimDone: 'Suscripción vinculada a tu GamePro ID.',
  claimPendingLead:
    'Encontramos una suscripción pagada con tu correo verificado. Confirma para vincularla a tu GamePro ID.',
  claimInvalid: 'Este enlace no es válido, caducó o pertenece a otra cuenta.',
  claimSignIn: 'Inicia sesión con la cuenta que recibió este enlace y ábrelo de nuevo.',
  disputeHold: 'Acceso en pausa por una disputa de pago.',
  stActive: 'Activa',
  stGrace: 'Pago pendiente (periodo de gracia)',
  stSuspended: 'Suspendida',
  stEnded: 'Finalizada',
  stNone: 'Esperando pago',
  stCanceling: 'Cancelación programada',
  guestLead: 'Suscríbete con tu correo. Si aún no tienes GamePro ID, creamos uno después del pago.',
  signInToSubscribe: 'Ya tengo GamePro ID — iniciar sesión',
  priceForRegion: 'Precio para tu región',
  otherMarkets: 'Otros países y monedas',
};

const fr: BillingMessages = {
  cycle: 'Cycle',
  memberSince: 'Abonné depuis',
  nextCharge: 'Prochain prélèvement',
  market: 'Région',
  save: 'économisez',
  pastDueTitle: 'Paiement en attente',
  pastDueBody:
    'Nous n’avons pas pu débiter votre abonnement. Mettez à jour votre moyen de paiement ou réglez la facture en attente pour garder l’accès.',
  suspendedBody:
    'Votre accès est suspendu pour défaut de paiement. Régularisez et il revient immédiatement, avec toute votre progression.',
  cancelingBody:
    'Votre abonnement ne sera pas renouvelé. Vous gardez l’accès jusqu’à la date de fin. Vous avez changé d’avis ? Réactivez en un clic.',
  endedBody:
    'Abonnement terminé. Votre compte reste actif et vous pouvez vous réabonner à tout moment.',
  updatePayment: 'Mettre à jour le moyen de paiement',
  payInvoice: 'Régler la facture en attente',
  changePlan: 'Changer de formule (mensuel ↔ annuel)',
  cancelSub: 'Résilier l’abonnement',
  cancelHint:
    'Sans frais ni engagement : l’accès continue jusqu’à la fin de la période déjà payée.',
  reactivate: 'Réactiver l’abonnement',
  reactivated: 'Abonnement réactivé : le renouvellement automatique est de nouveau actif.',
  actionFailed: 'Impossible de terminer maintenant. Réessayez dans quelques instants.',
  portal: 'Portail de facturation (cartes, factures et données fiscales)',
  invoicePdf: 'PDF',
  invPaid: 'Payée',
  invOpen: 'En attente',
  invVoid: 'Annulée',
  invUncollectible: 'Irrécouvrable',
  entAll: 'Accès complet',
  entBonus: 'Contenu bonus (formule annuelle)',
  helpTitle: 'Questions fréquentes',
  helpCancel:
    'Puis-je résilier à tout moment ? Oui. La résiliation s’applique au prochain renouvellement et l’accès continue jusqu’à la fin de la période payée.',
  helpFail:
    'Et si un paiement échoue ? Vous avez une période de grâce avec l’accès maintenu et des rappels par e-mail. Mettez simplement à jour votre carte.',
  helpSwitch:
    'Puis-je passer à l’annuel ? Oui, via « Changer de formule ». Stripe affiche le montant exact avant confirmation. Le contenu bonus est réservé à l’annuel.',
  helpSecurity:
    'Les données de carte restent chez Stripe ; GamePro ne voit ni ne stocke jamais le numéro.',
  nav: 'Abonnement',
  title: 'Mon abonnement',
  stTrial: 'Essai gratuit',
  trialUntil: 'Essai gratuit jusqu’au',
  checkoutTrial:
    'Essai gratuit activé. Rien n’a été débité aujourd’hui ; l’accès apparaît ici en quelques secondes.',
  trialCta: 'Essayer {days} jours gratuits',
  trialTerms:
    'Nouveau : {days} jours gratuits. Vous enregistrez votre carte aujourd’hui et n’êtes débité qu’après {days} jours. Nous vous prévenons par e-mail avant. Résiliez avant et vous ne payez rien.',
  cancelTrialHint:
    'Résiliez avant la date ci-dessus et vous ne payez rien. L’accès continue jusqu’à la fin de l’essai.',
  none: 'Vous n’avez pas encore d’abonnement actif.',
  plans: 'Formules disponibles',
  subscribe: 'S’abonner',
  manage: 'Gérer le paiement et les factures',
  status: 'Statut',
  renews: 'Renouvellement le',
  ends: 'Se termine le',
  graceUntil: 'Accès maintenu jusqu’au',
  access: 'Accès débloqués',
  noAccess: 'Aucun accès payant pour le moment.',
  invoices: 'Factures',
  invoiceView: 'Voir la facture',
  amount: 'Montant',
  monthly: 'mensuel',
  yearly: 'annuel',
  currency: 'Devise',
  checkoutSuccess:
    'Paiement envoyé. Dès que Stripe le confirme, votre accès apparaît ici (cela peut prendre quelques secondes).',
  checkoutCanceled: 'Paiement annulé. Rien n’a été débité.',
  alreadySubscribed:
    'Vous avez déjà cette formule. Utilisez « Gérer » pour la modifier ou la résilier.',
  unavailable: 'Abonnements indisponibles pour le moment. Réessayez plus tard.',
  invalidPlan: 'Formule invalide.',
  claimTitle: 'Associer l’abonnement',
  claimDone: 'Abonnement associé à votre GamePro ID.',
  claimPendingLead:
    'Nous avons trouvé un abonnement payé avec votre adresse vérifiée. Confirmez pour le lier à votre GamePro ID.',
  claimInvalid: 'Ce lien est invalide, a expiré ou appartient à un autre compte.',
  claimSignIn: 'Connectez-vous avec le compte qui a reçu ce lien et ouvrez-le à nouveau.',
  disputeHold: 'Accès suspendu suite à une contestation de paiement.',
  stActive: 'Actif',
  stGrace: 'Paiement en attente (période de grâce)',
  stSuspended: 'Suspendu',
  stEnded: 'Terminé',
  stNone: 'En attente de paiement',
  stCanceling: 'Résiliation programmée',
  guestLead:
    'Abonnez-vous avec votre e-mail. Si vous n’avez pas encore de GamePro ID, nous en créons un après le paiement.',
  signInToSubscribe: 'J’ai déjà un GamePro ID — se connecter',
  priceForRegion: 'Prix pour votre région',
  otherMarkets: 'Autres pays et devises',
};

const ALL: Record<Locale, BillingMessages> = { 'pt-BR': ptBR, 'pt-PT': ptPT, en, es, fr };

export function bt(locale: Locale, key: BillingKey): string {
  return ALL[locale][key];
}
