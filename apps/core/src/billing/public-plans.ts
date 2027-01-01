/**
 * O que a página pública de planos mostra a quem não entrou (modo de pagamento e ofertas), guardado na memória.
 *
 * Buscadores e robôs abrem `/subscribe` o dia todo, e cada visita acordava o banco por 5 min. Com o banco em uso, a
 * página consulta sempre. Com ele em repouso, usa a cópia, que só vale enquanto nada aconteceu no processo desde a
 * leitura: qualquer pedido que possa mudar um preço (painel, webhook, tarefa) invalida. O preço cobrado nunca sai
 * daqui: a compra confere tudo no servidor.
 */
import type { Db } from '../db/db.js';
import type { ActivityGate } from '../lib/activity.js';
import { trialDaysFor } from './checkout.js';
import { getPaymentMode, type PaymentMode } from './payment-mode.js';
import { planOffers, type PlanOffer } from './subscribe-page.js';

export interface PublicPlansData {
  mode: PaymentMode;
  offers: PlanOffer[];
  /** Dias de teste grátis oferecidos a quem ainda não entrou. */
  trialDays: number;
}
export interface PublicPlans {
  get(): Promise<PublicPlansData>;
  /** Lê de novo e guarda. As tarefas chamam ao fim da janela, com o banco ainda acordado. */
  refresh(): Promise<PublicPlansData>;
}

export function createPublicPlans(
  db: Db,
  livemode: boolean,
  activity: ActivityGate | undefined,
): PublicPlans {
  let kept: { data: PublicPlansData; stamp: number } | null = null;
  const refresh = async (): Promise<PublicPlansData> => {
    // Marca tirada antes da leitura: o que acontecer durante ela já invalida a cópia.
    const stamp = activity?.stamp();
    const data = {
      mode: await getPaymentMode(db, { fresh: true }),
      offers: await planOffers(db, livemode),
      trialDays: await trialDaysFor(db, livemode, { userId: null, email: null }),
    };
    if (stamp !== undefined) kept = { data, stamp };
    return data;
  };
  return {
    refresh,
    get: () =>
      activity && kept && !activity.awake() && kept.stamp === activity.stamp()
        ? Promise.resolve(kept.data)
        : refresh(),
  };
}
