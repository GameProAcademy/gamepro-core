/**
 * Página pós-pagamento de quem comprou sem estar logado (Missão 3.0, problema 1).
 * Só confirma o pagamento depois de ler a Checkout Session na Stripe (status `complete` e pagamento `paid`)
 * e mostra o estado real da conta no Core: criada e e-mail enviado, ou ainda em preparação.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { resolveLocale } from '../i18n/messages.js';
import { alertBox, authPage, escapeHtml } from '../interaction/html.js';
import type { BillingRuntime } from './checkout.js';
import { getPaymentMode } from './payment-mode.js';

type Key =
  | 'title'
  | 'paid'
  | 'trial'
  | 'notConfirmed'
  | 'expired'
  | 'accountReady'
  | 'accountPreparing'
  | 'emailSent'
  | 'emailPending'
  | 'openEmail'
  | 'howLink'
  | 'notArrived'
  | 'newLink'
  | 'signIn'
  | 'unavailable';

const T: Record<Locale, Record<Key, string>> = {
  'pt-BR': {
    title: 'Verifique seu e-mail',
    paid: 'Pagamento recebido. Obrigado por assinar o Passe GamePro!',
    trial:
      'Teste grátis ativado. Nada foi cobrado hoje. A primeira cobrança só acontece no fim do teste, e você pode cancelar antes na sua conta.',
    notConfirmed:
      'Ainda não recebemos a confirmação do pagamento. Esta página atualiza sozinha; se você cancelou, nada foi cobrado.',
    expired: 'Esta sessão de pagamento expirou e nada foi cobrado.',
    accountReady: 'Seu GamePro ID está pronto.',
    accountPreparing:
      'Estamos preparando seu GamePro ID. Isso leva poucos segundos; esta página atualiza sozinha.',
    emailSent: 'Enviamos o e-mail de boas-vindas para {email}.',
    emailPending: 'O e-mail de boas-vindas para {email} está sendo enviado.',
    openEmail: 'Abra o e-mail "Bem-vindo ao Passe GamePro" e toque em "Entrar agora".',
    howLink:
      'O link de acesso entra direto na sua conta, vale por 24 horas e funciona uma única vez. No mesmo e-mail, "Definir senha" cria uma senha para entrar depois.',
    notArrived:
      'Não chegou? Confira o spam e a aba Promoções e aguarde alguns minutos. O remetente é GamePro ID.',
    newLink:
      'Para um link novo, entre no GamePro ID com o e-mail usado na compra e escolha "Receber link de acesso por e-mail" ou "Esqueci minha senha". Nunca enviamos links por outro canal.',
    signIn: 'Entrar no GamePro ID',
    unavailable: 'Não foi possível consultar o pagamento agora. Tente atualizar a página.',
  },
  'pt-PT': {
    title: 'Verifique o seu e-mail',
    paid: 'Pagamento recebido. Obrigado por subscrever o Passe GamePro!',
    trial:
      'Teste grátis ativado. Nada foi cobrado hoje. A primeira cobrança só acontece no fim do teste, e pode cancelar antes na sua conta.',
    notConfirmed:
      'Ainda não recebemos a confirmação do pagamento. Esta página atualiza-se sozinha; se cancelou, nada foi cobrado.',
    expired: 'Esta sessão de pagamento expirou e nada foi cobrado.',
    accountReady: 'O seu GamePro ID está pronto.',
    accountPreparing:
      'Estamos a preparar o seu GamePro ID. Demora poucos segundos; esta página atualiza-se sozinha.',
    emailSent: 'Enviámos o e-mail de boas-vindas para {email}.',
    emailPending: 'O e-mail de boas-vindas para {email} está a ser enviado.',
    openEmail: 'Abra o e-mail "Bem-vindo ao Passe GamePro" e toque em "Entrar agora".',
    howLink:
      'A ligação de acesso entra diretamente na sua conta, é válida durante 24 horas e funciona uma única vez. No mesmo e-mail, "Definir palavra-passe" cria uma palavra-passe para entrar depois.',
    notArrived: 'Não chegou? Verifique o spam e aguarde alguns minutos. O remetente é GamePro ID.',
    newLink:
      'Para uma ligação nova, entre no GamePro ID com o e-mail usado na compra e escolha "Receber ligação de acesso por e-mail" ou "Esqueci-me da palavra-passe". Nunca enviamos ligações por outro canal.',
    signIn: 'Entrar no GamePro ID',
    unavailable: 'Não foi possível consultar o pagamento agora. Tente atualizar a página.',
  },
  en: {
    title: 'Check your email',
    paid: 'Payment received. Thanks for subscribing to the GamePro Pass!',
    trial:
      'Your free trial is on. Nothing was charged today. The first charge only happens when the trial ends, and you can cancel before that in your account.',
    notConfirmed:
      "We haven't received the payment confirmation yet. This page refreshes on its own; if you canceled, nothing was charged.",
    expired: 'This payment session expired and nothing was charged.',
    accountReady: 'Your GamePro ID is ready.',
    accountPreparing:
      "We're setting up your GamePro ID. It takes a few seconds; this page refreshes on its own.",
    emailSent: 'We sent the welcome email to {email}.',
    emailPending: 'The welcome email to {email} is on its way.',
    openEmail: 'Open the "Welcome to the GamePro Pass" email and tap "Sign in now".',
    howLink:
      'The sign-in link takes you straight into your account, is valid for 24 hours and works once. In the same email, "Set password" creates a password for later.',
    notArrived: "Didn't get it? Check spam and wait a few minutes. The sender is GamePro ID.",
    newLink:
      'For a new link, go to GamePro ID with the email used for the purchase and choose "Email me a sign-in link" or "Forgot password". We never send links through any other channel.',
    signIn: 'Sign in to GamePro ID',
    unavailable: "We couldn't check the payment right now. Try refreshing the page.",
  },
  es: {
    title: 'Revisa tu correo',
    paid: 'Pago recibido. ¡Gracias por suscribirte al Pase GamePro!',
    trial:
      'Prueba gratis activada. Hoy no se cobró nada. El primer cobro llega al final de la prueba y puedes cancelar antes en tu cuenta.',
    notConfirmed:
      'Todavía no recibimos la confirmación del pago. Esta página se actualiza sola; si cancelaste, no se cobró nada.',
    expired: 'Esta sesión de pago expiró y no se cobró nada.',
    accountReady: 'Tu GamePro ID está listo.',
    accountPreparing:
      'Estamos preparando tu GamePro ID. Tarda unos segundos; esta página se actualiza sola.',
    emailSent: 'Enviamos el correo de bienvenida a {email}.',
    emailPending: 'El correo de bienvenida a {email} se está enviando.',
    openEmail: 'Abre el correo "Bienvenido al Pase GamePro" y toca "Entrar ahora".',
    howLink:
      'El enlace de acceso entra directo a tu cuenta, vale 24 horas y funciona una sola vez. En el mismo correo, "Definir contraseña" crea una contraseña para después.',
    notArrived: '¿No llegó? Revisa el spam y espera unos minutos. El remitente es GamePro ID.',
    newLink:
      'Para un enlace nuevo, entra en GamePro ID con el correo usado en la compra y elige "Recibir enlace de acceso por correo" u "Olvidé mi contraseña". Nunca enviamos enlaces por otro canal.',
    signIn: 'Entrar en GamePro ID',
    unavailable: 'No fue posible consultar el pago ahora. Intenta actualizar la página.',
  },
  fr: {
    title: 'Vérifiez votre e-mail',
    paid: 'Paiement reçu. Merci de vous être abonné au Pass GamePro !',
    trial:
      "Essai gratuit activé. Rien n'a été débité aujourd'hui. Le premier prélèvement n'a lieu qu'à la fin de l'essai, et vous pouvez résilier avant depuis votre compte.",
    notConfirmed:
      "Nous n'avons pas encore reçu la confirmation du paiement. Cette page se met à jour toute seule ; si vous avez annulé, rien n'a été débité.",
    expired: "Cette session de paiement a expiré et rien n'a été débité.",
    accountReady: 'Votre GamePro ID est prêt.',
    accountPreparing:
      'Nous préparons votre GamePro ID. Cela prend quelques secondes ; cette page se met à jour toute seule.',
    emailSent: "Nous avons envoyé l'e-mail de bienvenue à {email}.",
    emailPending: "L'e-mail de bienvenue à {email} est en cours d'envoi.",
    openEmail: "Ouvrez l'e-mail « Bienvenue dans le Pass GamePro » et touchez « Se connecter ».",
    howLink:
      "Le lien d'accès vous connecte directement, il est valable 24 heures et ne fonctionne qu'une fois. Dans le même e-mail, « Définir le mot de passe » crée un mot de passe pour plus tard.",
    notArrived:
      "Rien reçu ? Vérifiez les spams et patientez quelques minutes. L'expéditeur est GamePro ID.",
    newLink:
      "Pour un nouveau lien, allez sur GamePro ID avec l'e-mail de l'achat et choisissez « Recevoir un lien de connexion » ou « Mot de passe oublié ». Nous n'envoyons jamais de liens par un autre canal.",
    signIn: 'Se connecter à GamePro ID',
    unavailable: "Impossible de vérifier le paiement pour le moment. Essayez d'actualiser la page.",
  },
};

export function checkoutDoneText(
  locale: Locale,
  key: Key,
  vars: Record<string, string> = {},
): string {
  return T[locale][key].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

export function maskEmail(v: string | null | undefined): string {
  if (!v || !v.includes('@')) return '';
  const [u = '', d = ''] = v.split('@');
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
}

export type DoneState =
  | { kind: 'unavailable' }
  | { kind: 'expired' }
  | { kind: 'pending' }
  | {
      kind: 'paid';
      /** Teste grátis: cartão cadastrado, nada cobrado. */
      trial: boolean;
      account: 'ready' | 'preparing';
      email: 'sent' | 'pending';
      maskedEmail: string;
    };

/** Estado real: Stripe (pagamento) + Core (conta e e-mail). Exportado para teste. */
export async function checkoutDoneState(
  db: Db,
  rt: BillingRuntime,
  sessionId: string,
): Promise<DoneState> {
  if (!rt.stripe) return { kind: 'unavailable' };
  let s: Record<string, unknown>;
  try {
    s = await rt.stripe.get(`/v1/checkout/sessions/${sessionId}`);
  } catch {
    return { kind: 'unavailable' };
  }
  if (s.livemode !== rt.livemode || s.mode !== 'subscription') return { kind: 'unavailable' };
  if (s.status === 'expired') return { kind: 'expired' };
  const paid =
    s.status === 'complete' &&
    (s.payment_status === 'paid' || s.payment_status === 'no_payment_required');
  if (!paid) return { kind: 'pending' };
  const meta = s.metadata as { gamepro_trial?: unknown } | null | undefined;
  const details = s.customer_details as { email?: unknown } | null | undefined;
  const email = typeof details?.email === 'string' ? details.email : null;
  const customer = typeof s.customer === 'string' ? s.customer : '';
  const [link] = await db.query<{ user_id: string | null; link_status: string }>(
    `select user_id, link_status from billing_customers where stripe_customer_id = $1`,
    [customer],
  );
  const ready = link?.link_status === 'linked' && Boolean(link.user_id);
  let sent = false;
  if (ready) {
    const [m] = await db.query(
      `select 1 from email_outbox where user_id = $1 and status = 'sent'
          and template in ('billing_account_created', 'billing_subscription_started',
                           'billing_trial_account_created', 'billing_trial_started') limit 1`,
      [link?.user_id],
    );
    sent = Boolean(m);
  }
  return {
    kind: 'paid',
    trial: s.payment_status === 'no_payment_required' && Number(meta?.gamepro_trial ?? 0) > 0,
    account: ready ? 'ready' : 'preparing',
    email: sent ? 'sent' : 'pending',
    maskedEmail: maskEmail(email),
  };
}

export function registerCheckoutDone(app: FastifyInstance, db: Db, rt: BillingRuntime): void {
  // Estado comercial global, público (landing pages e telas das plataformas). A decisão de segurança
  // continua no servidor de cada fluxo; isto só informa.
  app.get('/v1/commercial', async (_req, reply) => {
    const mode = await getPaymentMode(db);
    return reply
      .header('cache-control', 'public, max-age=15')
      .send({ payment_mode: mode, signup: mode === 'free' ? 'open' : 'checkout' });
  });

  app.get('/checkout/done', async (req, reply) => {
    const q = req.query as { session_id?: unknown; lang?: unknown };
    const locale = resolveLocale(
      req.headers['accept-language'],
      typeof q.lang === 'string' ? q.lang : undefined,
    );
    const id = z
      .string()
      .regex(/^cs_(test|live)_[A-Za-z0-9]{10,200}$/)
      .safeParse(q.session_id);
    const state: DoneState = id.success
      ? await checkoutDoneState(db, rt, id.data)
      : { kind: 'unavailable' };
    const tx = (k: Key, v: Record<string, string> = {}) =>
      escapeHtml(checkoutDoneText(locale, k, v));
    const l = encodeURIComponent(locale);
    let body: string;
    let refresh = false;
    if (state.kind === 'paid') {
      refresh = state.account === 'preparing' || state.email === 'pending';
      body = `${alertBox('success', checkoutDoneText(locale, state.trial ? 'trial' : 'paid'))}
<p>${tx(state.account === 'ready' ? 'accountReady' : 'accountPreparing')}</p>
<p>${tx(state.email === 'sent' ? 'emailSent' : 'emailPending', { email: state.maskedEmail })}</p>
<ol class="steps"><li>${tx('openEmail')}</li><li>${tx('howLink')}</li></ol>
<p class="hint">${tx('notArrived')}</p>
<p class="hint">${tx('newLink')}</p>
<p><a class="btn btn-ghost" href="/account?lang=${l}">${tx('signIn')}</a></p>`;
    } else if (state.kind === 'pending') {
      refresh = true;
      body = alertBox('info', checkoutDoneText(locale, 'notConfirmed'));
    } else if (state.kind === 'expired') {
      body = alertBox('info', checkoutDoneText(locale, 'expired'));
    } else {
      body = alertBox('error', checkoutDoneText(locale, 'unavailable'));
    }
    const html = authPage({
      locale,
      title: checkoutDoneText(locale, 'title'),
      panel: `<div class="panel-head" data-checkout-done="${state.kind}"><span class="eyebrow">GamePro ID</span><h2>${tx('title')}</h2></div>${body}`,
    });
    reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer');
    // Enquanto o pagamento ou a conta estão a caminho, a página se atualiza sozinha (sem script).
    if (refresh) reply.header('refresh', '5');
    return reply.send(html);
  });
}
