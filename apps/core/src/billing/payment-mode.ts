/**
 * Pagamento Global — Liga/Desliga (Missão 4.0). Fonte única de verdade do modo comercial do ecossistema.
 *
 * - `free`: nenhum checkout; cadastro público do GamePro ID aberto; as plataformas liberam o acesso pelo modo
 *   global gratuito (origem `global_free_mode`), sem assinatura fictícia nem compra registrada.
 * - `paid`: o checkout Stripe é a porta de entrada; o cadastro público direto (formulário e FACEIT) fica
 *   fechado; a conta nasce depois do pagamento confirmado. Login, recuperação de senha e contas existentes
 *   continuam funcionando.
 *
 * A troca é transacional e idempotente: grava o histórico (quem, antes, depois, quando, justificativa) e
 * enfileira um aviso `commercial.mode` assinado para cada plataforma conectada, com versão crescente (a
 * plataforma ignora versões antigas). Nunca toca em contas, assinaturas, faturas ou direitos existentes.
 */
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { platformTargets } from '../identity/platform-accounts.js';

export type PaymentMode = 'free' | 'paid';
export const PAYMENT_MODES: readonly PaymentMode[] = ['free', 'paid'];

const TTL_MS = 5_000;
let cache: { mode: PaymentMode; at: number } | null = null;

/** Limpa o cache local (usado depois da troca e nos testes). */
export function resetPaymentModeCache(): void {
  cache = null;
}

/** Último modo lido (para telas síncronas). A decisão de segurança sempre usa `getPaymentMode`. */
export function cachedPaymentMode(): PaymentMode {
  return cache?.mode ?? 'paid';
}

/** Modo atual. Sem registro (banco antigo), o comportamento seguro é o pago: nunca abre cadastro por engano. */
export async function getPaymentMode(db: Db, opts: { fresh?: boolean } = {}): Promise<PaymentMode> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.mode;
  const [row] = await db.query<{ value: unknown }>(
    `select value from billing_settings where key = 'payment_mode'`,
  );
  const mode: PaymentMode = row?.value === 'free' ? 'free' : 'paid';
  cache = { mode, at: Date.now() };
  return mode;
}

export interface PaymentModeChange {
  ok: boolean;
  changed: boolean;
  previous: PaymentMode;
  mode: PaymentMode;
  version: string;
  notified: number;
  error?: 'reason_required';
}

/**
 * Troca o modo. Exige justificativa (10+ caracteres). Repetir o mesmo modo não muda nada nem reenvia avisos,
 * a não ser com `resend` (para reenviar o estado às plataformas depois de uma falha de entrega).
 */
export async function setPaymentMode(
  db: Db,
  input: { mode: PaymentMode; actor: string | null; reason: string; resend?: boolean },
): Promise<PaymentModeChange> {
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 500) {
    const cur = await getPaymentMode(db, { fresh: true });
    return {
      ok: false,
      changed: false,
      previous: cur,
      mode: cur,
      version: '0',
      notified: 0,
      error: 'reason_required',
    };
  }
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.query<{ value: unknown }>(
      `select value from billing_settings where key = 'payment_mode' for update`,
    );
    const previous: PaymentMode = row?.value === 'free' ? 'free' : 'paid';
    const changed = previous !== input.mode;
    const [v] = await tx.query<{ v: string }>(
      `select (extract(epoch from clock_timestamp()) * 1000000)::bigint::text as v`,
    );
    const version = v?.v ?? '0';
    if (!changed && !input.resend) {
      return { previous, changed, version, notified: 0 };
    }
    await tx.query(
      `insert into billing_settings (key, value, updated_by, updated_at) values ('payment_mode', $1::jsonb, $2, now())
       on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
      [JSON.stringify(input.mode), input.actor],
    );
    await tx.query(
      `insert into billing_payment_mode_history (previous_mode, new_mode, version, reason, actor_user_id, result)
       values ($1, $2, $3, $4, $5, $6)`,
      [previous, input.mode, version, reason, input.actor, changed ? 'changed' : 'resent'],
    );
    // Todas as plataformas conectadas (as mesmas que recebem contas e direitos).
    const targets = await platformTargets(tx);
    const free = new Set(
      (
        await tx.query<{ app_key: string }>(
          `select app_key from billing_applications where pricing = 'free'`,
        )
      ).map((r) => r.app_key),
    );
    for (const t of targets) {
      // Produto marcado como grátis no Admin continua grátis com o Pagamento Global ligado.
      const mode: PaymentMode = free.has(t.app_key) ? 'free' : input.mode;
      await tx.query(
        `insert into product_events (client_id, app_key, user_id, type, data)
         values ($1, $2, null, 'commercial.mode', $3)`,
        [t.client_id, t.app_key, JSON.stringify({ payment_mode: mode, version })],
      );
    }
    return { previous, changed, version, notified: targets.length };
  });
  resetPaymentModeCache();
  return { ok: true, mode: input.mode, ...result };
}

type Key = 'closedTitle' | 'closedBody' | 'subscribeCta' | 'signInCta' | 'freeActive';

const T: Record<Locale, Record<Key, string>> = {
  'pt-BR': {
    closedTitle: 'Cadastro pelo Passe GamePro',
    closedBody:
      'Novas contas do GamePro ID são criadas depois da assinatura do Passe GamePro. Escolha seu plano: após o pagamento confirmado, você recebe o e-mail de acesso. Já tem conta? Entre normalmente.',
    subscribeCta: 'Ver planos do Passe GamePro',
    signInCta: 'Entrar com minha conta',
    freeActive:
      'O acesso às plataformas GamePro está liberado gratuitamente no momento. Nenhuma assinatura é necessária.',
  },
  'pt-PT': {
    closedTitle: 'Registo pelo Passe GamePro',
    closedBody:
      'As novas contas do GamePro ID são criadas depois da subscrição do Passe GamePro. Escolha o seu plano: após o pagamento confirmado, recebe o e-mail de acesso. Já tem conta? Entre normalmente.',
    subscribeCta: 'Ver planos do Passe GamePro',
    signInCta: 'Entrar com a minha conta',
    freeActive:
      'O acesso às plataformas GamePro está disponível gratuitamente neste momento. Não é necessária nenhuma subscrição.',
  },
  en: {
    closedTitle: 'Sign up with the GamePro Pass',
    closedBody:
      'New GamePro ID accounts are created after you subscribe to the GamePro Pass. Pick your plan: once the payment is confirmed, you get the access email. Already have an account? Just sign in.',
    subscribeCta: 'See GamePro Pass plans',
    signInCta: 'Sign in to my account',
    freeActive: 'Access to the GamePro platforms is free right now. No subscription is needed.',
  },
  es: {
    closedTitle: 'Registro con el Pase GamePro',
    closedBody:
      'Las cuentas nuevas de GamePro ID se crean después de suscribirte al Pase GamePro. Elige tu plan: cuando se confirme el pago, recibirás el correo de acceso. ¿Ya tienes cuenta? Entra normalmente.',
    subscribeCta: 'Ver planes del Pase GamePro',
    signInCta: 'Entrar con mi cuenta',
    freeActive:
      'El acceso a las plataformas GamePro es gratuito en este momento. No se necesita suscripción.',
  },
  fr: {
    closedTitle: 'Inscription avec le Pass GamePro',
    closedBody:
      'Les nouveaux comptes GamePro ID sont créés après la souscription au Pass GamePro. Choisissez votre formule : une fois le paiement confirmé, vous recevez l’e-mail d’accès. Déjà un compte ? Connectez-vous normalement.',
    subscribeCta: 'Voir les formules du Pass GamePro',
    signInCta: 'Me connecter',
    freeActive:
      "L'accès aux plateformes GamePro est gratuit pour le moment. Aucun abonnement n'est nécessaire.",
  },
};

export function paymentModeText(locale: Locale, key: Key): string {
  return T[locale][key];
}
