/**
 * Revisões de cobrança (Missão 3.0):
 * - detecção de possíveis duplicidades (mesmo cliente/e-mail com várias assinaturas vivas do mesmo plano,
 *   mesmo método de pagamento) — **nunca** cancela, reembolsa ou altera nada na Stripe;
 * - exclusões da migração decididas pelo dono;
 * - revisão individual de acesso legado (contas do GamePro ID sem assinatura viva);
 * - aviso de cobrança enviado às plataformas (popup global).
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.js';
import { normalizeEmail } from '../identity/users.js';
import { listAll, type StripeApi, type StripeObject } from './stripe-api.js';
import { enqueueEntitlementsEvent } from './entitlement-events.js';

export const LIVE_SUB_STATUSES = new Set(['active', 'trialing', 'past_due']);

export interface SubFact {
  subscription: string;
  customer: string;
  email: string | null;
  status: string;
  /** Plano GamePro ou, sem plano, o produto Stripe. */
  plan: string;
  created: number;
  /** Impressão do cartão (só usada para comparar; nunca exibida nem gravada em claro). */
  paymentFingerprint?: string | null;
}

export interface ReviewCandidate {
  kind: 'duplicate_subscription' | 'duplicate_customer_email' | 'same_payment_method';
  dedupeKey: string;
  title: string;
  details: {
    reason: string;
    subscriptions: string[];
    customers: string[];
    /** A assinatura mais antiga do grupo (sugestão de qual manter; a decisão é do administrador). */
    oldest: string;
    excluded?: string[];
  };
}

const short = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/**
 * Agrupa assinaturas vivas que parecem duplicadas. Puro e determinístico (testável).
 * Assinaturas excluídas pelo dono continuam no grupo (para a revisão mostrar), marcadas em `excluded`.
 */
export function detectDuplicates(
  facts: SubFact[],
  excluded: Set<string> = new Set(),
): ReviewCandidate[] {
  const live = facts.filter((f) => LIVE_SUB_STATUSES.has(f.status));
  const out: ReviewCandidate[] = [];
  const group = (
    kind: ReviewCandidate['kind'],
    keyOf: (f: SubFact) => string | null,
    title: string,
    reason: string,
    minCustomers = 1,
  ) => {
    const by = new Map<string, SubFact[]>();
    for (const f of live) {
      const k = keyOf(f);
      if (!k) continue;
      by.set(k, [...(by.get(k) ?? []), f]);
    }
    for (const [k, list] of by) {
      const customers = [...new Set(list.map((f) => f.customer))].sort();
      if (list.length < 2 || customers.length < minCustomers) continue;
      const sorted = [...list].sort(
        (a, b) => a.created - b.created || a.subscription.localeCompare(b.subscription),
      );
      const subscriptions = sorted.map((f) => f.subscription);
      const ex = subscriptions.filter((s) => excluded.has(s));
      out.push({
        kind,
        dedupeKey: `${kind}:${short(`${k}|${subscriptions.join(',')}`)}`,
        title,
        details: {
          reason,
          subscriptions,
          customers,
          oldest: subscriptions[0] ?? '',
          ...(ex.length ? { excluded: ex } : {}),
        },
      });
    }
  };
  group(
    'duplicate_subscription',
    (f) => `${f.customer}|${f.plan}`,
    'Mesmo cliente com várias assinaturas vivas do mesmo plano',
    'mesmo_cliente_mesmo_plano',
  );
  group(
    'duplicate_customer_email',
    (f) => (f.email ? `${normalizeEmail(f.email)}|${f.plan}` : null),
    'Mesmo e-mail em vários clientes Stripe com assinaturas vivas do mesmo plano',
    'mesmo_email_varios_clientes',
    2,
  );
  group(
    'same_payment_method',
    (f) => (f.paymentFingerprint ? `${f.paymentFingerprint}|${f.plan}` : null),
    'Mesmo método de pagamento em várias assinaturas vivas do mesmo plano',
    'mesmo_metodo_de_pagamento',
    2,
  );
  return out;
}

/** Grava (ou atualiza) os itens de revisão. Nunca reabre um item já decidido. */
export async function recordReviewCandidates(
  db: Db,
  livemode: boolean,
  candidates: ReviewCandidate[],
): Promise<number> {
  let n = 0;
  for (const c of candidates) {
    const rows = await db.query(
      `insert into billing_review_items (kind, dedupe_key, livemode, title, details)
       values ($1, $2, $3, $4, $5)
       on conflict (dedupe_key) do update set details = excluded.details, last_detected_at = now(),
         updated_at = now()
       returning id`,
      [c.kind, c.dedupeKey, livemode, c.title, JSON.stringify(c.details)],
    );
    n += rows.length;
  }
  return n;
}

export async function excludedSubscriptions(db: Db, livemode: boolean): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(
    `select stripe_subscription_id as id from billing_migration_exclusions where livemode = $1`,
    [livemode],
  );
  return new Set(rows.map((r) => r.id));
}

export async function isExcluded(db: Db, subscriptionId: string): Promise<boolean> {
  const [r] = await db.query(
    `select 1 from billing_migration_exclusions where stripe_subscription_id = $1`,
    [subscriptionId],
  );
  return Boolean(r);
}

/** Fatos das assinaturas vindas da Stripe (cliente expandido ou mapa de clientes). */
export function factsFromStripe(
  subscriptions: StripeObject[],
  customers: Map<string, StripeObject>,
  planOfPrice: (priceId: string, productId: string) => string,
): SubFact[] {
  const facts: SubFact[] = [];
  for (const s of subscriptions) {
    const customer = typeof s.customer === 'string' ? s.customer : '';
    const c = customers.get(customer);
    const items =
      (s.items as { data?: { price?: { id?: string; product?: string } }[] } | undefined)?.data ??
      [];
    const price = items[0]?.price;
    const pm = s.default_payment_method;
    const fp =
      pm && typeof pm === 'object' && 'card' in pm
        ? ((pm as { card?: { fingerprint?: string } }).card?.fingerprint ?? null)
        : null;
    facts.push({
      subscription: String(s.id),
      customer,
      email: c && typeof c.email === 'string' ? c.email : null,
      status: String(s.status),
      plan: planOfPrice(price?.id ?? '', String(price?.product ?? '')),
      created: typeof s.created === 'number' ? s.created : 0,
      paymentFingerprint: fp ? short(fp) : null,
    });
  }
  return facts;
}

// ─────────────────────────── Revisão de acesso legado ───────────────────────────

export interface StripeAccessSummary {
  customers: number;
  subscriptionStatuses: string[];
  paidInvoices: number;
  totalPaid: Record<string, number>;
  lastPayment: string | null;
  disputes: number;
  lostDisputes: number;
  unpaid: boolean;
}

/** Lê da Stripe (somente leitura) o histórico de quem usa esse e-mail. */
export async function summarizeStripeByEmail(
  api: StripeApi,
  email: string,
): Promise<StripeAccessSummary> {
  const customers = await listAll(api, '/v1/customers', { email });
  const summary: StripeAccessSummary = {
    customers: customers.length,
    subscriptionStatuses: [],
    paidInvoices: 0,
    totalPaid: {},
    lastPayment: null,
    disputes: 0,
    lostDisputes: 0,
    unpaid: false,
  };
  const statuses = new Set<string>();
  let last = 0;
  for (const c of customers) {
    const id = String(c.id);
    for (const s of await listAll(api, '/v1/subscriptions', { customer: id, status: 'all' })) {
      statuses.add(String(s.status));
    }
    for (const inv of await listAll(api, '/v1/invoices', { customer: id, status: 'paid' })) {
      const paid = typeof inv.amount_paid === 'number' ? inv.amount_paid : 0;
      if (paid <= 0) continue;
      summary.paidInvoices += 1;
      const cur = String(inv.currency ?? '').toUpperCase();
      summary.totalPaid[cur] = (summary.totalPaid[cur] ?? 0) + paid;
      const t = typeof inv.created === 'number' ? inv.created : 0;
      if (t > last) last = t;
    }
    for (const ch of await listAll(api, '/v1/charges', { customer: id })) {
      if (ch.disputed === true) summary.disputes += 1;
    }
  }
  summary.subscriptionStatuses = [...statuses].sort();
  summary.unpaid = statuses.has('unpaid') || statuses.has('past_due');
  summary.lastPayment = last ? new Date(last * 1000).toISOString() : null;
  return summary;
}

export type LegacyDecision =
  'granted' | 'granted_temporary' | 'denied' | 'revoked' | 'paused' | 'resumed';

/** Ciclo da liberação manual escolhido pelo admin. */
export type ManualCycle = 'week' | 'month' | 'year' | 'unlimited';
export const MANUAL_CYCLES: readonly ManualCycle[] = ['week', 'month', 'year', 'unlimited'];

/** Fim do ciclo a partir de agora (sem limite → null). */
export function cycleEnd(cycle: ManualCycle, from: Date = new Date()): Date | null {
  if (cycle === 'unlimited') return null;
  const d = new Date(from.getTime());
  if (cycle === 'week') d.setUTCDate(d.getUTCDate() + 7);
  else if (cycle === 'month') d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

/**
 * Decisão individual sobre uma conta com liberação manual (antiga "revisão de acesso legado"). Conceder cria
 * direitos `legacy_review` em todas as plataformas do plano Passe pelo ciclo escolhido (ou até uma data);
 * pausar suspende esses direitos sem apagá-los; retomar os reativa; revogar os encerra. Essas contas não
 * seguem as regras de pagamento e nada é enviado à Stripe.
 */
export async function decideLegacyAccess(
  tx: Db,
  input: {
    reviewId: string;
    decision: LegacyDecision;
    reason: string;
    until: Date | null;
    actor: string;
    cycle?: ManualCycle;
  },
): Promise<{ ok: boolean; error?: string; userId?: string }> {
  const [rev] = await tx.query<{
    user_id: string;
    decision: string;
    decision_until: string | null;
  }>(
    `select user_id, decision, decision_until from billing_access_reviews where id = $1 for update`,
    [input.reviewId],
  );
  if (!rev) return { ok: false, error: 'not_found' };
  const sourceId = `review:${input.reviewId}`;
  const apps = await tx.query<{ app_key: string }>(
    `select distinct e.app_key from gamepro_plan_entitlements e
       join gamepro_plans p on p.id = e.plan_id and p.slug = 'passe' and p.status = 'active'
       join billing_applications a on a.app_key = e.app_key and a.active
      where e.active and e.recurring_interval is null`,
  );
  const touched = new Set<string>();
  const why = `legacy_review:${input.actor}: ${input.reason}`;
  const moveGrants = async (from: string[], to: 'revoked' | 'suspended' | 'active') => {
    const moved = await tx.query<{ id: string; app_key: string; prev: string }>(
      `update entitlement_grants g set status = $3, updated_at = now()
         from (select id, status as prev from entitlement_grants
                where source_type = 'legacy_review' and source_id = $1 and user_id = $2
                  and status = any($4::text[]) for update) o
        where g.id = o.id
        returning g.id, g.app_key, o.prev`,
      [sourceId, rev.user_id, to, from],
    );
    for (const g of moved) {
      touched.add(g.app_key);
      await tx.query(
        `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, $2, $3, $4)`,
        [g.id, g.prev, to, why],
      );
    }
    return moved.length;
  };
  let decision: string = input.decision;
  let until: Date | null = null;
  let cycle: ManualCycle | null = null;
  if (input.decision === 'granted' || input.decision === 'granted_temporary') {
    if (input.decision === 'granted_temporary') {
      if (!input.until || input.until.getTime() <= Date.now())
        return { ok: false, error: 'invalid_until' };
      until = input.until;
    } else {
      cycle = input.cycle ?? 'unlimited';
      until = cycleEnd(cycle);
    }
    if (!apps.length) return { ok: false, error: 'no_plan_apps' };
    for (const { app_key } of apps) {
      const [g] = await tx.query<{ id: string }>(
        `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, ends_at)
         values ($1, $2, 'all_access', 'legacy_review', $3, 'active', $4)
         on conflict (source_type, source_id, app_key, entitlement_key) do update
           set status = 'active', ends_at = excluded.ends_at, updated_at = now()
         returning id`,
        [rev.user_id, app_key, sourceId, until],
      );
      touched.add(app_key);
      await tx.query(
        `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, null, 'active', $2)`,
        [g?.id ?? '', why],
      );
    }
  } else if (input.decision === 'paused') {
    if ((await moveGrants(['active', 'grace'], 'suspended')) === 0)
      return { ok: false, error: 'nothing_to_pause' };
    until = rev.decision_until ? new Date(rev.decision_until) : null;
  } else if (input.decision === 'resumed') {
    if (rev.decision !== 'paused') return { ok: false, error: 'not_paused' };
    if ((await moveGrants(['suspended'], 'active')) === 0)
      return { ok: false, error: 'not_paused' };
    decision = rev.decision_until ? 'granted_temporary' : 'granted';
    until = rev.decision_until ? new Date(rev.decision_until) : null;
  } else if (input.decision === 'revoked') {
    if ((await moveGrants(['active', 'grace', 'suspended'], 'revoked')) === 0)
      return { ok: false, error: 'nothing_to_revoke' };
  } else if (['granted', 'granted_temporary', 'paused'].includes(rev.decision)) {
    // "Não conceder" depois de uma concessão equivale a revogar a concessão.
    await moveGrants(['active', 'grace', 'suspended'], 'revoked');
  }
  await tx.query(
    `update billing_access_reviews
        set decision = $2, decision_until = $3, decided_by = $4, decided_at = now(),
            cycle = case when $2 in ('granted', 'granted_temporary', 'paused') then coalesce($5, cycle) else null end,
            updated_at = now()
      where id = $1`,
    [input.reviewId, decision, until, input.actor, cycle],
  );
  await tx.query(
    `insert into billing_access_review_history (review_id, action, reason, until, actor_user_id)
     values ($1, $2, $3, $4, $5)`,
    [
      input.reviewId,
      input.decision,
      cycle ? `${input.reason} [ciclo: ${cycle}]` : input.reason,
      until,
      input.actor,
    ],
  );
  if (touched.size) await enqueueEntitlementsEvent(tx, rev.user_id, [...touched]);
  return { ok: true, userId: rev.user_id };
}

/**
 * Detecção periódica (na reconciliação): duplicidades entre as assinaturas vivas da Stripe, vínculos de
 * identidade pendentes e eventos de webhook que esgotaram as tentativas. Só cria itens de revisão.
 */
export async function detectReconcileReviews(
  db: Db,
  livemode: boolean,
  subscriptions: StripeObject[],
  customers: StripeObject[],
): Promise<number> {
  const byId = new Map(customers.map((c) => [String(c.id), c]));
  const plans = await db.query<{ price: string; slug: string }>(
    `select pp.stripe_price_id as price, p.slug from gamepro_plan_prices pp
       join gamepro_plans p on p.id = pp.plan_id where pp.livemode = $1`,
    [livemode],
  );
  const planOf = new Map(plans.map((p) => [p.price, p.slug]));
  const facts = factsFromStripe(
    subscriptions,
    byId,
    (price, product) => planOf.get(price) ?? product,
  );
  let n = await recordReviewCandidates(
    db,
    livemode,
    detectDuplicates(facts, await excludedSubscriptions(db, livemode)),
  );
  const pending = await db.query<{ id: string }>(
    `select stripe_customer_id as id from billing_customers
      where livemode = $1 and link_status in ('pending', 'conflict')`,
    [livemode],
  );
  for (const p of pending) {
    await db.query(
      `insert into billing_review_items (kind, dedupe_key, livemode, title, details)
       values ('identity_pending', $1, $2, 'Cliente Stripe com vínculo de identidade pendente ou em conflito', $3)
       on conflict (dedupe_key) do update set last_detected_at = now(), updated_at = now()`,
      [`identity_pending:${p.id}`, livemode, JSON.stringify({ customers: [p.id] })],
    );
    n++;
  }
  const dead = await db.query<{ id: string; type: string }>(
    `select stripe_event_id as id, type from stripe_webhook_events where livemode = $1 and status = 'dead'`,
    [livemode],
  );
  for (const d of dead) {
    await db.query(
      `insert into billing_review_items (kind, dedupe_key, livemode, title, details)
       values ('webhook_failed', $1, $2, 'Evento de webhook não processado após todas as tentativas', $3)
       on conflict (dedupe_key) do update set last_detected_at = now(), updated_at = now()`,
      [`webhook_failed:${d.id}`, livemode, JSON.stringify({ event: d.id, type: d.type })],
    );
    n++;
  }
  return n;
}

/**
 * Concessões com data final (manual e revisão de acesso legado) expiram sozinhas, e as plataformas recebem
 * a foto nova dos direitos. Direitos de assinatura seguem o estado da assinatura (webhook/reconciliação).
 */
export async function expireTimedGrants(db: Db, now: Date = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.query<{
      id: string;
      user_id: string;
      app_key: string;
      source_type: string;
      source_id: string;
    }>(
      `update entitlement_grants set status = 'expired', updated_at = now()
        where source_type in ('manual', 'legacy_review') and status in ('active', 'grace')
          and ends_at is not null and ends_at <= $1
        returning id, user_id, app_key, source_type, source_id`,
      [now],
    );
    const byUser = new Map<string, Set<string>>();
    for (const r of rows) {
      await tx.query(
        `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, 'active', 'expired', 'ends_at')`,
        [r.id],
      );
      byUser.set(r.user_id, (byUser.get(r.user_id) ?? new Set()).add(r.app_key));
      if (r.source_type === 'legacy_review' && r.source_id.startsWith('review:')) {
        await tx.query(
          `insert into billing_access_review_history (review_id, action, reason)
           select id, 'revoked', 'expirou no fim do ciclo da liberação manual' from billing_access_reviews
            where id = $1::uuid and decision in ('granted', 'granted_temporary')`,
          [r.source_id.slice('review:'.length)],
        );
        await tx.query(
          `update billing_access_reviews set decision = 'revoked', updated_at = now()
            where id = $1::uuid and decision in ('granted', 'granted_temporary')`,
          [r.source_id.slice('review:'.length)],
        );
      }
    }
    for (const [userId, apps] of [...byUser].sort(([a], [b]) => a.localeCompare(b)))
      await enqueueEntitlementsEvent(tx, userId, [...apps]);
    return rows.length;
  });
}
