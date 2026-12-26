import { RETURN_COOKIE } from '../interaction/return-to.js';
import { LOCALE_COOKIE } from './request-context.js';

/**
 * Economia do banco (Neon Free: 100 CU-h por mês; o banco só dorme após 5 min sem consultas).
 *
 * As tarefas de fundo consultavam o banco a cada 5–60 s, dia e noite, e o banco nunca dormia: 186 CU-h em
 * 31 dias, quase o dobro da cota. Quando a cota acaba, o Neon suspende o banco e o login de todos os
 * produtos para. Aqui as tarefas só rodam em três momentos:
 *  1. por 75 s após um pedido de verdade (login, webhook da Stripe, painel);
 *  2. na hora em que vence o próximo item já agendado no banco (nova tentativa, carência, lembrete, prazo);
 *  3. numa ronda por hora, rede de segurança para o que escapar dos dois anteriores.
 *
 * O estado vive só na memória, de propósito: todo início de processo conta como atividade, então um deploy
 * ou uma queda nunca deixa as tarefas paradas.
 */
export interface ActivityGate {
  /** Chegou um pedido que pode ter deixado trabalho na fila. */
  touch(): void;
  /** Hora do próximo item agendado no banco (null = nenhum). Substitui a anterior. */
  wakeAt(due: Date | null): void;
  /** As tarefas de fundo podem consultar o banco agora? */
  awake(): boolean;
  /** Muda a cada atividade ou ronda. Igual = nada aconteceu no processo desde a última vez. */
  stamp(): number;
}

/**
 * Mais que o maior intervalo das tarefas (60 s): todas rodam pelo menos uma vez em cada janela. Não precisa de
 * folga para novas tentativas, porque a hora delas é agendada. Cada segundo a mais custa banco ligado em
 * cada visita.
 */
export const AWAKE_MS = 75_000;
export const SWEEP_MS = 75_000;
export const SWEEP_EVERY_MS = 60 * 60_000;

export interface GateTimes {
  awake: number;
  sweepEvery: number;
  sweep: number;
}

export function createActivityGate(
  now: () => number = Date.now,
  times: GateTimes = { awake: AWAKE_MS, sweepEvery: SWEEP_EVERY_MS, sweep: SWEEP_MS },
): ActivityGate {
  // O início do processo conta como atividade: o que ficou na fila antes do deploy sai logo.
  let until = now() + times.awake;
  let due: number | null = null;
  return {
    touch() {
      until = Math.max(until, now() + times.awake);
    },
    stamp: () => until,
    wakeAt(at) {
      due = at ? at.getTime() : null;
    },
    awake() {
      const t = now();
      if (t < until) return true;
      if ((due !== null && t >= due) || t - until >= times.sweepEvery) {
        due = null;
        until = t + times.sweep;
        return true;
      }
      return false;
    },
  };
}

/** Verificações de saúde e arquivos: não tocam o banco nem deixam trabalho. */
const STATIC =
  /^\/(?:health|ready|assets\/|favicon|robots\.txt|app\.webmanifest|app\/(?:sw\.js|install|offline)|\.well-known\/assetlinks)/;
/**
 * Únicos caminhos em que um GET sem sessão pode deixar algo na fila (volta da FACEIT, da compra, APIs). Em
 * `/account`, sem sessão só há formulário, link de e-mail a confirmar ou ida ao login: o trabalho nasce no POST.
 */
const ANONYMOUS_WORK = /^\/(?:oauth\/(?!jwks)|v1\/|auth\/|welcome|checkout\/)/;

/**
 * Cookies de preferência: idioma e plataforma de origem. Não são sessão. O robô que segue `/locale/…` recebe
 * o de idioma e, na visita seguinte, passava por pessoa conectada.
 */
const PREFERENCES = new Set([LOCALE_COOKIE, RETURN_COOKIE]);
const hasSession = (cookie: string | undefined): boolean =>
  (cookie ?? '')
    .split(';')
    .map((c) => c.split('=', 1)[0]?.trim() ?? '')
    .some((name) => name !== '' && !PREFERENCES.has(name));

/**
 * O pedido pode deixar trabalho para as tarefas de fundo? Robô de busca e scanner só fazem GET, sem sessão:
 * abrem a página, não deixam nada na fila e não precisam acordar o banco. Na dúvida, conta; o que escapar
 * sai na ronda de hora em hora.
 */
export const countsAsActivity = (req: {
  url?: string | undefined;
  method?: string | undefined;
  headers: { cookie?: string | undefined; authorization?: string | undefined };
}): boolean => {
  const path = req.url ?? '/';
  if (STATIC.test(path)) return false;
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (!read || hasSession(req.headers.cookie) || req.headers.authorization) return true;
  return ANONYMOUS_WORK.test(path);
};
