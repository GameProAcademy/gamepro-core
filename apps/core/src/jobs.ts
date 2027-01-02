/**
 * Tarefas de fundo do Core, no mesmo processo do servidor (ADR-0001, ADR-0011). Fora de `server.ts` para o
 * ciclo inteiro (atividade, parada, sono do banco, retomada) ser testável com um PostgreSQL de verdade.
 */
import type { BillingContext } from './billing/notify.js';
import {
  expireGracePeriods,
  GRACE_REMINDER_DAY,
  processPendingEvents,
  sendGraceReminders,
} from './billing/processor.js';
import { sendGaConversions, type GaClient } from './billing/ga4.js';
import { reconcileSubscriptions } from './billing/reconcile.js';
import { expireTimedGrants } from './billing/reviews.js';
import type { StripeApi } from './billing/stripe-api.js';
import { bonusNoticesDue, sendBonusNotices } from './bonus/notify.js';
import type { Db } from './db/db.js';
import { INVITES_DUE, sendLobbyWelcomes, sendPassInvites } from './billing/lobby-mail.js';
import { provisionEntitledUsers, provisionFreeProducts } from './identity/platform-accounts.js';
import type { ActivityGate } from './lib/activity.js';
import { drainOutbox, type Sender } from './mail/outbox.js';

export interface JobLog {
  info(data: Record<string, unknown>, msg: string): void;
  error(data: Record<string, unknown>, msg: string): void;
}

export interface JobOptions {
  db: Db;
  activity: ActivityGate;
  log: JobLog;
  graceDays: number;
  ctx: BillingContext;
  /** Sem remetente (staging em `outbox`), nada é enviado. */
  sender: Sender | null;
  /** Google Analytics pelo servidor; ausente = nada é enviado. */
  ga?: GaClient;
  livemode?: boolean;
  /** Sem chave da Stripe, não há reconciliação. */
  stripe: StripeApi | undefined;
  deliverPlatformEvents: () => Promise<number>;
  /** Última coisa antes de parar de consultar o banco. */
  beforeRest?: () => Promise<void>;
}

export const JOB_INTERVALS = {
  mail: 5_000,
  billing: 10_000,
  platform: 30_000,
  /** De quanto em quanto tempo o processo olha, sem tocar no banco, se a janela acabou. */
  watch: 5_000,
  reconcile: 6 * 3_600_000,
  /** Primeira reconciliação 2 min depois do início: cada deploy reiniciava o relógio de 6 h, e ela podia nunca rodar. */
  firstReconcile: 120_000,
};

/**
 * Quando vence o próximo item que nenhum pedido vai anunciar: nova tentativa de webhook, e-mail ou aviso,
 * lembrete e fim de carência, fim de liberação com prazo. `justMissed` (ms) inclui o que venceu agora mesmo,
 * depois da última passada das tarefas. O que venceu antes disso e não saiu espera a ronda, para um item
 * preso nunca manter o banco acordado.
 */
export async function nextDueAt(db: Db, mail: boolean, justMissed = 0): Promise<Date | null> {
  const [row] = await db.query<{ at: string | Date | null }>(
    `select min(at) as at from (
       select next_attempt_at as at from stripe_webhook_events where status in ('received', 'failed')
       union all select next_attempt_at from product_events where status = 'pending'
       union all select next_attempt_at from email_outbox where status = 'pending' and $1::boolean
       union all select due from (${INVITES_DUE}) i where $1::boolean
       union all select due from (${bonusNoticesDue()}) b where $1::boolean
       union all select unnest(array[grace_until, grace_until - interval '1 day',
                                     past_due_since + make_interval(days => $2::int)])
         from billing_subscriptions where access_status = 'grace'
       union all select ends_at from entitlement_grants
         where source_type in ('manual', 'legacy_review') and status in ('active', 'grace')
     ) due where at > now() - $3::int * interval '1 millisecond'`,
    [mail, GRACE_REMINDER_DAY, justMissed],
  );
  return row?.at ? new Date(row.at) : null;
}

/** Liga as tarefas. Devolve quem as desliga (o que estiver em andamento termina ou é desfeito pelo banco). */
export function startJobs(o: JobOptions, every = JOB_INTERVALS): () => void {
  const { db, activity, log, sender, stripe } = o;
  const failed = (msg: string) => (err: unknown) => log.error({ err }, msg);
  const timers: NodeJS.Timeout[] = [];
  let running = 0;
  /** `run` devolve quantos itens saíram. Fila andando mantém a janela aberta: um lote grande não para no meio. */
  const whenAwake = (ms: number, run: () => Promise<number>, name: string) =>
    timers.push(
      setInterval(() => {
        if (!activity.awake()) return;
        running++;
        run()
          .then((done) => {
            if (done > 0) activity.touch();
          })
          .catch(failed(name))
          .finally(() => running--);
      }, ms),
    );

  if (sender) whenAwake(every.mail, () => drainOutbox(db, sender), 'mail outbox');

  // Eventos da Stripe, lembretes e fim de carência, liberações com prazo.
  whenAwake(
    every.billing,
    async () => {
      const events = await processPendingEvents(db, { graceDays: o.graceDays, ctx: o.ctx });
      return (
        events.processed +
        events.ignored +
        (await sendGraceReminders(db, new Date(), o.ctx)) +
        (await expireGracePeriods(db, new Date(), o.ctx)) +
        (await expireTimedGrants(db, new Date()))
      );
    },
    'billing processor',
  );

  // Teste iniciado e venda no Google Analytics (só de quem aceitou a medição no site).
  const { ga } = o;
  if (ga)
    whenAwake(
      every.platform,
      () => sendGaConversions(db, ga, o.livemode ?? false),
      'ga4 conversions',
    );

  // Avisos às plataformas. Contas criadas pelo billing ganham conta nelas antes da entrega (a foto dos
  // direitos vai de novo assim que a conta é criada lá).
  whenAwake(
    every.platform,
    async () => {
      const created = (await provisionEntitledUsers(db)) + (await provisionFreeProducts(db));
      const delivered = await o.deliverPlatformEvents();
      if (!sender) return created + delivered;
      const mails =
        (await sendLobbyWelcomes(db, o.ctx)) +
        (await sendPassInvites(db, o.ctx)) +
        (await sendBonusNotices(db, o.ctx));
      return created + delivered + mails;
    },
    'platform events',
  );

  // Fechada a janela e terminada a última tarefa, pergunta uma vez ao banco (ainda acordado) quando vence o
  // próximo item. Se a pergunta falhar, vale a ronda por hora.
  const justMissed = Math.max(every.mail, every.billing, every.platform) + every.watch;
  let ask = true;
  timers.push(
    setInterval(() => {
      if (activity.awake()) ask = true;
      else if (ask && running === 0) {
        ask = false;
        nextDueAt(db, sender !== null, justMissed)
          .then((at) => activity.wakeAt(at))
          .catch(failed('next due'));
        o.beforeRest?.().catch(failed('before rest'));
      }
    }, every.watch),
  );

  // Reconciliação (somente leitura na Stripe). Não depende da janela: é ela que acha o que nenhum webhook
  // contou. Ao terminar conta como atividade, para os avisos que ela gerar saírem em seguida.
  if (stripe) {
    const reconcile = () =>
      void reconcileSubscriptions(db, stripe, { graceDays: o.graceDays })
        .then((r) => log.info({ checked: r.checked, drift: r.drift }, 'billing reconcile'))
        .catch(failed('billing reconcile'))
        .finally(() => activity.touch());
    timers.push(setInterval(reconcile, every.reconcile));
    timers.push(setTimeout(reconcile, every.firstReconcile));
  }
  return () => timers.forEach((t) => clearInterval(t));
}
