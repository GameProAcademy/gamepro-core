/**
 * Economia do banco (Neon Free: 100 CU-h por mês; o banco só dorme após 5 min sem consultas).
 *
 * As tarefas de fundo consultavam o banco a cada 5–60 s, dia e noite, e o banco nunca dormia: ~186 CU-h
 * por mês, quase o dobro da cota. Quando a cota acaba, o Neon suspende o banco e o login de todos os
 * produtos para. Aqui as tarefas só rodam perto de um pedido de verdade (login, webhook da Stripe,
 * painel) e, sem pedidos, numa ronda por hora, que cuida do que depende só do relógio (carências,
 * lembretes, novas tentativas).
 */
export interface ActivityGate {
  /** Chegou um pedido que pode ter deixado trabalho na fila. */
  touch(): void;
  /** As tarefas de fundo podem consultar o banco agora? */
  awake(): boolean;
}

export const AWAKE_MS = 3 * 60_000;
export const SWEEP_EVERY_MS = 60 * 60_000;
/** A ronda dura mais que o maior intervalo das tarefas (60 s): todas rodam nela. */
export const SWEEP_MS = 75_000;

export function createActivityGate(now: () => number = Date.now): ActivityGate {
  // O início do processo conta como atividade: o que ficou na fila antes do deploy sai logo.
  let until = now() + AWAKE_MS;
  return {
    touch() {
      until = Math.max(until, now() + AWAKE_MS);
    },
    awake() {
      const t = now();
      if (t < until) return true;
      if (t - until >= SWEEP_EVERY_MS) {
        until = t + SWEEP_MS;
        return true;
      }
      return false;
    },
  };
}

/** Pedidos que não tocam o banco nem deixam trabalho: verificações de saúde e arquivos. */
export const countsAsActivity = (path: string): boolean =>
  !/^\/(?:health|ready|assets\/|favicon|robots\.txt)/.test(path);
