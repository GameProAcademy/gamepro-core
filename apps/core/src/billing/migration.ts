import type { Db } from '../db/db.js';
import { createPasswordlessUser, normalizeEmail } from '../identity/users.js';
import { ACCOUNT_SETUP_TTL_SECONDS, issueToken } from '../identity/tokens.js';
import { audit } from '../lib/audit.js';
import type { BillingContext } from './notify.js';
import { notifyUser } from './notify.js';
import { applySubscription, ensureCustomer, subscriptionSchema } from './processor.js';
import { listAll, type StripeApi, type StripeObject } from './stripe-api.js';
import { disputeBlocksNow, fetchDisputes, type RemoteDispute } from './disputes-sync.js';
import { syncSubscriptionGrants } from './entitlements.js';
import { localeForCountry, normalizeCountry } from './country-locale.js';
import { detectDuplicates, recordReviewCandidates } from './reviews.js';

/**
 * Migração dos assinantes legados (WordPress/UAP) para o GamePro Core.
 *
 * - Fonte: a própria Stripe (todas as assinaturas e clientes). O WordPress não guarda dado financeiro que a
 *   Stripe não tenha; o vínculo usuário ↔ cliente vem do e-mail do cliente na Stripe.
 * - **Não escreve nada na Stripe**: não cria cobrança, não altera contrato, não cancela assinatura.
 * - Idempotente: reexecutar não duplica clientes, assinaturas, contas nem direitos.
 * - Primeiro `simulation` (relatório de divergências), depois `import`.
 */

export type MigrationAction =
  | 'link_existing_account'
  | 'create_account'
  | 'already_linked'
  | 'record_only'
  | 'review'
  /** Excluída por decisão do dono: não grava, não vincula, não concede, não envia e-mail. */
  | 'excluded_by_owner';

export interface MigrationRow {
  subscription: string;
  customer: string;
  email: string | null;
  /** Nome do cliente na Stripe (o WordPress usava como nome de exibição). */
  name: string | null;
  /** País do endereço do cliente na Stripe (define o idioma, como no WordPress). */
  country: string | null;
  status: string;
  currency: string | null;
  amount: number | null;
  interval: string | null;
  products: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  action: MigrationAction;
  issues: string[];
}

export interface MigrationSummary {
  total: number;
  byStatus: Record<string, number>;
  byAction: Record<string, number>;
  byCurrency: Record<string, number>;
  issues: number;
  duplicateEmails: number;
}

const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

interface CustomerInfo {
  email: string | null;
  name: string | null;
  country: string | null;
  deleted: boolean;
}

function customerInfo(c: StripeObject | undefined): CustomerInfo {
  if (!c) return { email: null, name: null, country: null, deleted: true };
  const address = c.address;
  const country =
    address !== null && typeof address === 'object' && 'country' in address
      ? normalizeCountry(typeof address.country === 'string' ? address.country : null)
      : undefined;
  return {
    email: typeof c.email === 'string' && c.email.includes('@') ? c.email.trim() : null,
    name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 120) : null,
    country: country ?? null,
    deleted: c.deleted === true,
  };
}

export async function planMigration(
  db: Db,
  subscriptions: StripeObject[],
  customers: Map<string, StripeObject>,
  disputes: RemoteDispute[] = [],
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ rows: MigrationRow[]; summary: MigrationSummary }> {
  // Disputa aberta ou perdida sobre o pagamento do período ATUAL: o período não está pago (revisão).
  const disputedNow = new Set(
    disputes.filter((d) => disputeBlocksNow(d, nowSeconds)).map((d) => d.subscription ?? ''),
  );
  const rows: MigrationRow[] = [];
  const excluded = new Set(
    (
      await db.query<{ id: string }>(
        `select stripe_subscription_id as id from billing_migration_exclusions`,
      )
    ).map((r) => r.id),
  );
  const parsed = subscriptions.map((raw) => ({ raw, sub: subscriptionSchema.parse(raw) }));
  // E-mails com mais de uma assinatura viva = possível duplicidade (cobrança em dobro?).
  const liveByEmail = new Map<string, number>();
  for (const { sub } of parsed) {
    const email = customerInfo(customers.get(sub.customer)).email;
    if (email && LIVE_STATUSES.has(sub.status) && !excluded.has(sub.id)) {
      const k = normalizeEmail(email);
      liveByEmail.set(k, (liveByEmail.get(k) ?? 0) + 1);
    }
  }
  for (const { sub } of parsed) {
    const info = customerInfo(customers.get(sub.customer));
    const issues: string[] = [];
    const item = sub.items.data[0];
    const price = item?.price;
    const amount = price?.unit_amount ?? null;
    const products = sub.items.data.map((i) => i.price.product).join(',');
    if (sub.items.data.length !== 1) issues.push('itens_multiplos');
    if (!info.email) issues.push('sem_email');
    if (info.deleted) issues.push('cliente_excluido');
    const email = info.email ? normalizeEmail(info.email) : null;
    if (email && (liveByEmail.get(email) ?? 0) > 1 && LIVE_STATUSES.has(sub.status)) {
      issues.push('email_com_varias_assinaturas_vivas');
    }
    const [known] = await db.query<{ product: string | null }>(
      `select stripe_product_id as product from billing_prices where stripe_price_id = $1`,
      [price?.id ?? ''],
    );
    if (!known) issues.push('preco_fora_do_catalogo_sincronizado');
    const [policy] = await db.query(
      `select 1 from billing_access_policies where stripe_product_id = any($1::text[]) and active`,
      [sub.items.data.map((i) => i.price.product)],
    );
    if (!policy && LIVE_STATUSES.has(sub.status)) issues.push('produto_sem_politica_de_acesso');
    if (sub.status === 'past_due') issues.push('inadimplente_em_carencia');
    if (disputedNow.has(sub.id)) issues.push('disputa_no_periodo_atual');

    const [cust] = await db.query<{ link_status: string }>(
      'select link_status from billing_customers where stripe_customer_id = $1',
      [sub.customer],
    );
    const [account] = email
      ? await db.query<{ user_id: string }>(
          'select user_id from user_emails where email_normalized = $1',
          [email],
        )
      : [];
    let action: MigrationAction;
    if (excluded.has(sub.id)) {
      action = 'excluded_by_owner';
      issues.push('excluida_por_decisao_do_dono');
    } else if (cust?.link_status === 'linked') action = 'already_linked';
    else if (!LIVE_STATUSES.has(sub.status)) action = 'record_only';
    else if (
      !email ||
      info.deleted ||
      issues.includes('email_com_varias_assinaturas_vivas') ||
      issues.includes('disputa_no_periodo_atual')
    )
      action = 'review';
    else if (account) action = 'link_existing_account';
    else action = 'create_account';

    rows.push({
      subscription: sub.id,
      customer: sub.customer,
      email: info.email,
      name: info.name,
      country: info.country,
      status: sub.status,
      currency: sub.currency ?? price?.currency ?? null,
      amount,
      interval: price?.recurring?.interval ?? null,
      products,
      currentPeriodEnd: sub.current_period_end
        ? new Date(sub.current_period_end * 1000).toISOString()
        : item?.current_period_end
          ? new Date(item.current_period_end * 1000).toISOString()
          : null,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      action,
      issues,
    });
  }
  const count = (f: (r: MigrationRow) => string) =>
    rows.reduce<Record<string, number>>((acc, r) => {
      const k = f(r);
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
  return {
    rows,
    summary: {
      total: rows.length,
      byStatus: count((r) => r.status),
      byAction: count((r) => r.action),
      byCurrency: count((r) => r.currency ?? 'n/a'),
      issues: rows.filter((r) => r.issues.length).length,
      duplicateEmails: [...liveByEmail.values()].filter((n) => n > 1).length,
    },
  };
}

/** Lê assinaturas e clientes da Stripe (somente leitura). */
export async function fetchLegacyData(api: StripeApi) {
  const subscriptions = await listAll(api, '/v1/subscriptions', { status: 'all' });
  const customers = new Map<string, StripeObject>();
  for (const c of await listAll(api, '/v1/customers')) customers.set(String(c.id), c);
  const disputes = await fetchDisputes(api);
  return { subscriptions, customers, disputes };
}

/**
 * Executa (ou só simula) a migração e registra o run. Em `import`:
 * - grava cliente e assinatura pelo mesmo caminho dos webhooks (origem `legacy_wordpress`, evento sintético);
 * - `create_account`: cria GamePro ID sem senha (link de criação de senha só se `sendInvites`);
 * - `link_existing_account`: vincula ao GamePro ID existente com o mesmo e-mail (dados do próprio negócio,
 *   decisão do dono de migrar tudo), registrado em `billing_customer_links` com método `import`;
 * - `review`: só registra; nada é vinculado até revisão no Admin.
 */
export async function runMigration(
  db: Db,
  input: {
    livemode: boolean;
    mode: 'simulation' | 'import';
    actorUserId: string | null;
    subscriptions: StripeObject[];
    customers: Map<string, StripeObject>;
    disputes?: RemoteDispute[];
    graceDays: number;
    sendInvites: boolean;
    ctx?: BillingContext;
  },
): Promise<{ runId: number; summary: MigrationSummary; rows: MigrationRow[] }> {
  const [run] = await db.query<{ id: number }>(
    `insert into billing_migration_runs (livemode, mode, started_by) values ($1, $2, $3) returning id`,
    [input.livemode, input.mode, input.actorUserId],
  );
  const runId = Number(run?.id ?? 0);
  try {
    const { rows, summary } = await planMigration(
      db,
      input.subscriptions,
      input.customers,
      input.disputes ?? [],
    );
    await recordMigrationReviews(db, input.livemode, rows, input.subscriptions);
    if (input.mode === 'import') {
      const created = Math.floor(Date.now() / 1000);
      for (const row of rows) {
        const raw = input.subscriptions.find((s) => s.id === row.subscription);
        if (!raw || row.action === 'excluded_by_owner') continue;
        await db.transaction(async (tx) => {
          await applySubscription(
            tx,
            { id: `import_${runId}`, type: 'legacy_import', livemode: input.livemode, created },
            raw,
            { graceDays: input.graceDays, now: () => new Date() },
            'legacy_wordpress',
          );
          await tx.query(
            `update billing_subscriptions set imported_at = coalesce(imported_at, now())
              where stripe_subscription_id = $1`,
            [row.subscription],
          );
          const customer = await ensureCustomer(tx, row.customer, input.livemode);
          if (row.email) {
            await tx.query(
              `update billing_customers set email_normalized = coalesce(email_normalized, $2),
                  country = coalesce(country, $3) where id = $1`,
              [customer.id, normalizeEmail(row.email), row.country],
            );
          }
          if (customer.link_status === 'linked') return;
          let userId: string | null = null;
          let method: 'import' | 'auto_created' = 'import';
          if (row.action === 'link_existing_account' && row.email) {
            // E-mail que já tem GamePro ID: nunca vincula sozinho (missão Global Billing & Identity §9.2/§13.3).
            // Fica pendente; o titular confirma depois de entrar com o e-mail verificado (painel da
            // assinatura) ou pelo link de reivindicação, se os convites estiverem ligados.
            await tx.query(
              `update billing_customers set link_status = 'pending', updated_at = now()
                where id = $1 and link_status <> 'linked'`,
              [customer.id],
            );
            const [acc] = await tx.query<{ user_id: string }>(
              'select user_id from user_emails where email_normalized = $1',
              [normalizeEmail(row.email)],
            );
            if (acc && input.sendInvites && input.ctx) {
              const token = await issueToken(tx, acc.user_id, 'billing_claim', null, customer.id);
              const issuer = input.ctx.issuer;
              if (token)
                await notifyUser(tx, input.ctx, acc.user_id, 'billing_claim_subscription', (c) => ({
                  url: `${issuer}/account/subscription/claim?token=${token}&lang=${encodeURIComponent(c.locale)}`,
                }));
            }
            return;
          } else if (row.action === 'create_account' && row.email) {
            userId = await createPasswordlessUser(tx, {
              email: row.email,
              displayName: row.name ?? row.email.split('@')[0] ?? 'GamePro',
              locale: localeForCountry(row.country) ?? 'pt-BR',
              country: row.country ?? undefined,
            });
            method = 'auto_created';
            if (userId && input.sendInvites && input.ctx) {
              const token = await issueToken(
                tx,
                userId,
                'password_reset',
                null,
                undefined,
                ACCOUNT_SETUP_TTL_SECONDS,
              );
              const issuer = input.ctx.issuer;
              if (token) {
                await notifyUser(tx, input.ctx, userId, 'billing_migration_welcome', (c) => ({
                  url: `${issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(c.locale)}`,
                }));
              }
            }
          }
          if (!userId) return;
          await tx.query(
            `update billing_customers set user_id = $2, link_status = 'linked', updated_at = now() where id = $1`,
            [customer.id, userId],
          );
          await tx.query(
            `insert into billing_customer_links (customer_id, user_id, method, status, actor_user_id, reason)
             values ($1, $2, $3, 'linked', $4, $5)`,
            [customer.id, userId, method, input.actorUserId, `migração WordPress run ${runId}`],
          );
          const subs = await tx.query<{ stripe_subscription_id: string }>(
            'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
            [customer.id],
          );
          for (const s of subs)
            await syncSubscriptionGrants(tx, s.stripe_subscription_id, `import:${runId}`);
        });
      }
    }
    await db.query(
      `update billing_migration_runs set finished_at = now(), status = 'succeeded', summary = $2::jsonb,
          rows = $3::jsonb where id = $1`,
      [runId, JSON.stringify(summary), JSON.stringify(rows)],
    );
    await audit(db, {
      actorUserId: input.actorUserId,
      actorType: input.actorUserId ? 'admin' : 'system',
      action: `billing.migration.${input.mode}`,
      targetType: 'billing_migration_run',
      targetId: String(runId),
      outcome: 'success',
      metadata: { total: summary.total, byAction: summary.byAction },
    });
    return { runId, summary, rows };
  } catch (err) {
    await db.query(
      `update billing_migration_runs set finished_at = now(), status = 'failed',
          summary = $2 where id = $1`,
      [runId, { error: (err instanceof Error ? err.message : 'erro').slice(0, 300) }],
    );
    throw err;
  }
}

/**
 * Leva à fila de revisão do Admin o que a migração não resolve sozinha: duplicidades, disputas no período
 * atual e exclusões do dono. Só registra; nada é cancelado, reembolsado ou alterado na Stripe.
 */
async function recordMigrationReviews(
  db: Db,
  livemode: boolean,
  rows: MigrationRow[],
  subscriptions: StripeObject[],
): Promise<void> {
  const created = new Map(
    subscriptions.map((s) => [String(s.id), typeof s.created === 'number' ? s.created : 0]),
  );
  const excluded = new Set(
    rows.filter((r) => r.action === 'excluded_by_owner').map((r) => r.subscription),
  );
  const candidates = detectDuplicates(
    rows.map((r) => ({
      subscription: r.subscription,
      customer: r.customer,
      email: r.email,
      status: r.status,
      plan: r.products,
      created: created.get(r.subscription) ?? 0,
    })),
    excluded,
  );
  await recordReviewCandidates(db, livemode, candidates);
  for (const r of rows) {
    const extra: { kind: string; key: string; title: string }[] = [];
    if (r.issues.includes('disputa_no_periodo_atual'))
      extra.push({
        kind: 'lost_dispute',
        key: `lost_dispute:${r.subscription}`,
        title: 'Assinatura com pagamento do período atual contestado (sem acesso até decisão)',
      });
    if (r.action === 'excluded_by_owner')
      extra.push({
        kind: 'owner_excluded',
        key: `owner_excluded:${r.subscription}`,
        title:
          'Assinatura ignorada na migração por decisão do proprietário (nenhuma ação na Stripe)',
      });
    for (const x of extra) {
      await db.query(
        `insert into billing_review_items (kind, dedupe_key, livemode, title, details, status)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (dedupe_key) do update set details = excluded.details, last_detected_at = now(),
           updated_at = now()`,
        [
          x.kind,
          x.key,
          livemode,
          x.title,
          JSON.stringify({
            subscriptions: [r.subscription],
            customers: [r.customer],
            status: r.status,
          }),
          x.kind === 'owner_excluded' ? 'ignored_by_owner' : 'open',
        ],
      );
    }
  }
}
