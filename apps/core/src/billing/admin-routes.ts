import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { normalizeEmail, type UserRecord } from '../identity/users.js';
import { ADMIN_NAV } from '../admin/nav.js';
import { a, adminDate } from '../i18n/admin-text.js';
import { pageLocale } from '../i18n/page-locale.js';
import { issueToken } from '../identity/tokens.js';
import { enqueueEmail } from '../mail/outbox.js';
import type { Locale } from '../identity/users.js';
import {
  accountPage,
  alertBox,
  escapeHtml,
  hudCard,
  hudHead,
  statTiles,
} from '../interaction/html.js';
import { icon } from '../ui/art.js';
import { currentLocale } from '../lib/request-context.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { formatMoney } from '../mail/billing-templates.js';
import { sessionUser } from './account-routes.js';
import { RETIRED_BONUS_ENTITLEMENT, syncCatalog } from './catalog.js';
import type { BillingRuntime } from './checkout.js';
import { syncSubscriptionGrants } from './entitlements.js';
import { enqueueEntitlementsEvent } from './entitlement-events.js';
import {
  ALL_ACCESS,
  listPlans,
  planBenefits,
  planHistory,
  setPlanPlatforms,
  toggleBenefit,
  updatePlan,
} from './plans.js';
import { salesBySource } from './attribution.js';
import { billingMetrics, toCsv } from './metrics.js';
import { fetchLegacyData, runMigration } from './migration.js';
import type { BillingContext } from './notify.js';
import { applySubscription } from './processor.js';
import {
  ADMIN_ROLES,
  can,
  grantRole,
  PERMANENT_ROLES,
  revokeRole,
  rolesOf,
  type AdminRole,
  type Permission,
} from './rbac.js';
import { reconcileSubscriptions } from './reconcile.js';
import { decideLegacyAccess, summarizeStripeByEmail } from './reviews.js';
import { getPaymentMode, setPaymentMode } from './payment-mode.js';
import { addMissingCoreEvents, checkCoreWebhook } from './webhook-setup.js';

export interface AdminOptions {
  rt: BillingRuntime;
  ctx: BillingContext;
  graceDays: number;
  /** Chave para o token anti-CSRF dos formulários (primeira COOKIE_KEYS). */
  csrfKey: string;
  /** Importação de legado liberada neste ambiente (produção só após aprovação). */
  legacyImportEnabled: boolean;
  /** Sessão admin expira após este tempo desde o login (MFA recente). */
  maxSessionAgeSeconds?: number;
}

interface AdminSession {
  user: UserRecord;
  roles: AdminRole[];
  csrf: string;
}

const BASE = '/admin/subscriptions';
const SIGN_OUT = '/oauth/logout?client_id=gamepro-account';

const e = escapeHtml;
const dt = (v: string | null | undefined) => adminDate(v);
const money = (v: string | number | null | undefined, cur: string | null | undefined) =>
  v === null || v === undefined || !cur ? '—' : formatMoney(Number(v), cur, currentLocale());

/** Tabela de dados. `head` já traduzido; células já em HTML seguro. */
function table(head: string[], rows: string[][], empty = a('Nada encontrado.')): string {
  if (!rows.length) return `<p class="empty-state">${e(empty)}</p>`;
  return `<div class="table-wrap"><table class="data"><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

/** Campo com rótulo (formulários e filtros). */
function field(id: string, label: string, control: string, cls = ''): string {
  return `<div class="field${cls ? ` ${cls}` : ''}"><label for="${id}">${e(label)}</label>${control}</div>`;
}

function select(id: string, name: string, options: [string, string][], current: string): string {
  return `<select id="${id}" name="${name}">${options
    .map(([v, l]) => `<option value="${e(v)}"${v === current ? ' selected' : ''}>${e(l)}</option>`)
    .join('')}</select>`;
}

/** Barra de filtros (GET) alinhada em linha. */
function filterBar(fields: string): string {
  return `<form class="toolbar" method="get">${fields}<button class="btn btn-ghost" type="submit">${icon('search')}${e(a('Filtrar'))}</button></form>`;
}

/** Selo de estado: rótulo traduzido com cor. */
function pill(label: string, tone: 'ok' | 'warn' | 'danger' | 'muted' = 'muted'): string {
  return `<span class="badge badge-${tone}">${e(label)}</span>`;
}

/** Rótulos dos estados técnicos (Stripe e espelho local) no idioma da página. */
function statusText(v: string | null | undefined): string {
  switch (v) {
    case 'active':
      return a('ativa');
    case 'trialing':
      return a('em teste');
    case 'past_due':
      return a('pagamento atrasado');
    case 'unpaid':
      return a('não paga');
    case 'canceled':
      return a('cancelada');
    case 'incomplete':
      return a('incompleta');
    case 'incomplete_expired':
      return a('expirada');
    case 'paused':
      return a('pausada');
    case 'grace':
      return a('carência');
    case 'suspended':
      return a('suspensa');
    case 'ended':
      return a('encerrada');
    case 'none':
      return a('sem acesso');
    case 'linked':
      return a('vinculado');
    case 'pending':
      return a('pendente');
    case 'conflict':
      return a('conflito');
    case 'unlinked':
      return a('sem vínculo');
    case 'paid':
      return a('paga');
    case 'open':
      return a('em aberto');
    case 'void':
      return a('anulada');
    case 'draft':
      return a('rascunho');
    case 'uncollectible':
      return a('incobrável');
    case 'received':
      return a('recebido');
    case 'processed':
      return a('processado');
    case 'ignored':
      return a('ignorado');
    case 'failed':
      return a('falhou');
    case 'dead':
      return a('parado (dead-letter)');
    case 'succeeded':
      return a('concluído');
    case 'revoked':
      return a('revogado');
    case 'expired':
      return a('expirado');
    case 'core':
      return a('GamePro ID');
    case 'stripe':
      return a('Stripe');
    case 'legacy_wordpress':
      return a('WordPress (legado)');
    case 'manual':
      return a('manual');
    case 'subscription':
      return a('assinatura');
    case 'running':
      return a('em andamento');
    case 'completed':
      return a('concluída');
    case 'simulation':
      return a('simulação');
    case 'import':
      return a('importação');
    case 'won':
      return a('ganha');
    case 'lost':
      return a('perdida');
    case 'needs_response':
      return a('aguardando resposta');
    case 'under_review':
      return a('em análise');
    case 'warning_needs_response':
      return a('alerta: responder');
    case null:
    case undefined:
    case '':
      return '—';
    default:
      return v;
  }
}

const GOOD = new Set([
  'active',
  'trialing',
  'linked',
  'paid',
  'processed',
  'succeeded',
  'won',
  'completed',
]);
const BAD = new Set([
  'unpaid',
  'past_due',
  'suspended',
  'failed',
  'dead',
  'conflict',
  'lost',
  'uncollectible',
]);
function statusPill(v: string | null | undefined): string {
  const tone = v && GOOD.has(v) ? 'ok' : v && BAD.has(v) ? 'danger' : v ? 'warn' : 'muted';
  return pill(statusText(v), tone);
}

const yesNo = (v: boolean) => (v ? pill(a('sim'), 'ok') : pill(a('não'), 'muted'));
const mono = (v: string | null | undefined) =>
  v ? `<code class="mono-id">${e(v)}</code>` : '<span class="hint">—</span>';

/** Nome e descrição de cada função (papel) da equipe, no idioma da página. */
export function roleInfo(role: AdminRole): { label: string; desc: string } {
  switch (role) {
    case 'super_admin':
      return {
        label: a('Super administrador'),
        desc: a(
          'Acesso total: membros, cobrança, sistema e funções da equipe. Permanente: não pode ser removida.',
        ),
      };
    case 'billing_admin':
      return {
        label: a('Administrador de cobrança'),
        desc: a('Opera a cobrança: planos, cupons, reembolsos, disputas e acessos manuais.'),
      };
    case 'billing_support':
      return {
        label: a('Suporte de cobrança'),
        desc: a('Consulta a cobrança e vincula clientes da Stripe a contas GamePro ID.'),
      };
    case 'finance_readonly':
      return {
        label: a('Financeiro (somente leitura)'),
        desc: a('Vê faturas, reembolsos, métricas e relatórios. Não altera nada.'),
      };
    case 'subscription_manager':
      return {
        label: a('Gestor de assinaturas'),
        desc: a('Cancela, reativa assinaturas e cria cupons.'),
      };
    case 'auditor':
      return {
        label: a('Auditor'),
        desc: a('Somente leitura de tudo, incluindo o registro de auditoria e IPs.'),
      };
    case 'user_admin':
      return {
        label: a('Gestor de membros'),
        desc: a('Cria, bloqueia e desbloqueia membros, encerra sessões e vê IPs.'),
      };
    case 'user_support':
      return {
        label: a('Suporte a membros'),
        desc: a('Consulta membros e adiciona notas. Sem IPs e sem bloquear.'),
      };
  }
}

export function registerAdminRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  opts: AdminOptions,
): void {
  const issuerOrigin = new URL(opts.rt.issuer).origin;
  const maxAge = opts.maxSessionAgeSeconds ?? 12 * 3600;
  const livemode = opts.rt.livemode;

  const csrfFor = (userId: string, loginTs: number) =>
    createHmac('sha256', opts.csrfKey)
      .update(`admin-csrf:${userId}:${loginTs}`)
      .digest('base64url');

  function deny(reply: FastifyReply, code: number, msg: string) {
    return reply
      .code(code)
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        accountPage({
          locale: currentLocale(),
          active: '',
          title: a('Acesso negado'),
          content: `${hudHead(a('Administração'), a('Acesso negado'))}${alertBox('error', msg)}<div class="page-actions"><a class="btn" href="/account">${e(a('Voltar para a minha conta'))}</a></div>`,
          signOutHref: SIGN_OUT,
        }),
      );
  }

  /**
   * Admin exige: sessão do GamePro ID, conta com MFA por e-mail ligada, login feito COM o código (amr otp)
   * há no máximo 12 h, e ao menos um papel administrativo ativo. Cada ação ainda checa a permissão.
   */
  async function guard(
    req: FastifyRequest,
    reply: FastifyReply,
    perm: Permission,
  ): Promise<AdminSession | null> {
    const s = await sessionUser(provider, db, req, reply);
    if (!s) {
      reply.redirect('/account/login', 303);
      return null;
    }
    pageLocale(req, s.user.preferred_locale);
    const roles = await rolesOf(db, s.user.id);
    const fail = async (code: number, msg: string, reason: string) => {
      await audit(db, {
        actorUserId: s.user.id,
        actorType: 'admin',
        action: 'admin.access',
        targetType: 'admin_route',
        targetId: req.url.split('?')[0] ?? '',
        outcome: 'denied',
        ip: req.ip,
        metadata: { reason, perm },
      });
      await deny(reply, code, msg);
      return null;
    };
    if (!roles.length) return fail(403, a('Sua conta não tem função na equipe.'), 'no_role');
    // MFA do admin é opcional (decisão do dono, 15/12/2026). Quem ativou precisa ter entrado com o código:
    // uma sessão aberta antes de ativar a MFA não vale para o Admin.
    if (s.user.mfa_email_enabled && !s.amr.includes('otp')) {
      return fail(
        403,
        a(
          'Sua conta tem verificação em duas etapas ativa: saia e entre de novo usando o código enviado por e-mail.',
        ),
        'mfa_session_required',
      );
    }
    if (Date.now() / 1000 - s.loginTs > maxAge) {
      return fail(401, a('Sessão administrativa expirada. Saia e entre de novo.'), 'stale_login');
    }
    if (!can(roles, perm)) return fail(403, a('Sua função não permite esta ação.'), 'permission');
    return { user: s.user, roles, csrf: csrfFor(s.user.id, s.loginTs) };
  }

  /** POST: permissão + Origin + token anti-CSRF. */
  async function guardPost(
    req: FastifyRequest,
    reply: FastifyReply,
    perm: Permission,
  ): Promise<{ session: AdminSession; body: Record<string, unknown> } | null> {
    if (!sameOriginRequest(req, issuerOrigin)) {
      await reply.code(403).send({ error: 'forbidden' });
      return null;
    }
    const session = await guard(req, reply, perm);
    if (!session) return null;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const token = typeof body._csrf === 'string' ? body._csrf : '';
    const ok =
      token.length === session.csrf.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(session.csrf));
    if (!ok) {
      await reply.code(403).send({ error: 'csrf' });
      return null;
    }
    return { session, body };
  }

  const hidden = (s: AdminSession) => `<input type="hidden" name="_csrf" value="${e(s.csrf)}">`;
  /** Ação de linha: botão que abre um mini formulário sem esticar a tabela. */
  const rowAction = (
    s: AdminSession,
    label: string,
    action: string,
    fields: string,
    tone: 'default' | 'danger' = 'default',
  ) =>
    `<details class="row-act"><summary class="btn btn-ghost btn-sm${tone === 'danger' ? ' tone-danger' : ''}">${e(label)}</summary><form class="row-form" method="post" action="${action}">${hidden(s)}${fields}<button class="btn btn-sm${tone === 'danger' ? ' btn-danger' : ''}" type="submit">${e(label)}</button></form></details>`;
  /** Botão único que envia um POST (alternar, reprocessar, revogar). */
  const quickPost = (
    s: AdminSession,
    action: string,
    fields: string,
    label: string,
    cls = 'btn btn-ghost btn-sm',
    confirm?: string,
  ) =>
    `<form class="quick-form" method="post" action="${action}"${confirm ? ` data-confirm="${e(confirm)}"` : ''}>${hidden(s)}${fields}<button class="${cls}" type="submit">${e(label)}</button></form>`;
  /** Formulário em grade (criar/conceder), dentro de um cartão. */
  const formGrid = (
    s: AdminSession,
    action: string,
    fields: string,
    submit: string,
    danger = false,
  ) =>
    `<form class="form-grid" method="post" action="${action}">${hidden(s)}${fields}<div class="form-actions"><button class="btn${danger ? ' btn-danger' : ''}" type="submit">${e(submit)}</button></div></form>`;
  const back = (reply: FastifyReply, path: string, msg: { ok?: string; err?: string }) =>
    reply.redirect(
      `${BASE}${path}?${new URLSearchParams(msg.ok ? { ok: msg.ok } : { err: msg.err ?? a('Erro') })}`,
      303,
    );

  /** Página do Admin dentro do painel da conta (mesma barra lateral, submenus Cobrança e Sistema). */
  function render(
    reply: FastifyReply,
    req: FastifyRequest,
    _s: AdminSession,
    active: string,
    title: string,
    content: string,
    sub?: string,
  ) {
    const q = req.query as { ok?: unknown; err?: unknown };
    const flash =
      typeof q.ok === 'string'
        ? alertBox('success', q.ok.slice(0, 300))
        : typeof q.err === 'string'
          ? alertBox('error', q.err.slice(0, 300))
          : '';
    const group = ADMIN_NAV.find((g) => g.items.some((i) => i.key === active));
    const eyebrow = `${group ? group.label() : a('Administração')} // GamePro ID`;
    return reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        accountPage({
          locale: currentLocale(),
          active,
          title: `${title} · Admin`,
          content: `${hudHead(eyebrow, title, sub, livemode ? 'LIVE' : a('TESTE'))}${flash}${content}`,
          signOutHref: SIGN_OUT,
        }),
      );
  }

  async function adminAudit(
    s: AdminSession,
    req: FastifyRequest,
    action: string,
    target: { type: string; id: string },
    outcome: 'success' | 'failure' | 'denied',
    metadata: Record<string, unknown> = {},
  ) {
    await audit(db, {
      actorUserId: s.user.id,
      actorType: 'admin',
      action,
      targetType: target.type,
      targetId: target.id,
      outcome,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      metadata,
    });
  }

  const stripeOr = (reply: FastifyReply, path: string) => {
    if (!opts.rt.stripe || opts.rt.stripe.livemode !== livemode) {
      void back(reply, path, {
        err: a('Stripe não configurada neste ambiente (STRIPE_SECRET_KEY).'),
      });
      return null;
    }
    return opts.rt.stripe;
  };

  async function userByEmail(email: string): Promise<string | null> {
    const [u] = await db.query<{ user_id: string }>(
      'select user_id from user_emails where email_normalized = $1',
      [normalizeEmail(email)],
    );
    return u?.user_id ?? null;
  }

  // ───────────────────────────── Painel ─────────────────────────────
  app.get(BASE, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const m = await billingMetrics(db, livemode);
    const mfaHint = s.user.mfa_email_enabled
      ? ''
      : alertBox(
          'info',
          a(
            'Verificação em duas etapas desligada na sua conta. Recomendado para a equipe: ative em Segurança.',
          ),
        );
    const big = (v: string | number) => `<span class="big">${e(String(v))}</span>`;
    const last = m.lastReconciliation;
    const tiles = statTiles([
      {
        icon: 'alert',
        label: a('Disputas abertas'),
        value: big(m.openDisputes),
        tone: m.openDisputes ? 't' : 'ok',
      },
      {
        icon: 'bolt',
        label: a('Eventos parados'),
        value: big(m.deadEvents),
        tone: m.deadEvents ? 't' : 'ok',
      },
      {
        icon: 'link',
        label: a('Vínculos pendentes'),
        value: big(m.pendingLinks),
        tone: m.pendingLinks ? 'warn' : 'ct',
      },
      {
        icon: 'refresh',
        label: a('Última reconciliação'),
        value: last
          ? `${statusPill(last.status)}<span class="st-sub">${e(dt(last.at))} · ${e(a('{n} corrigida(s)', { n: last.drift }))}</span>`
          : `<span class="st-sub">${e(a('ainda não rodou'))}</span>`,
      },
    ]);
    const rows = m.byCurrency.map((c) => [
      `<strong>${e(c.currency.toUpperCase())}</strong>`,
      String(c.activeSubscriptions),
      String(c.graceSubscriptions),
      String(c.suspendedSubscriptions),
      e(money(c.mrr, c.currency === 'n/a' ? null : c.currency)),
      String(c.new30d),
      String(c.ended30d),
      `${(c.churn30d * 100).toFixed(1)}%`,
      e(money(c.revenue30d, c.currency === 'n/a' ? null : c.currency)),
      e(money(c.refunds30d, c.currency === 'n/a' ? null : c.currency)),
    ]);
    return render(
      reply,
      req,
      s,
      'billing.dashboard',
      a('Visão geral da cobrança'),
      `${mfaHint}${tiles}
${hudCard(
  a('Métricas por moeda'),
  `<p class="hint">${e(a('Valores de moedas diferentes nunca são somados. Últimos 30 dias.'))}</p>${table(
    [
      a('Moeda'),
      a('Ativas'),
      a('Carência'),
      a('Suspensas'),
      a('MRR'),
      a('Novas'),
      a('Encerradas'),
      a('Churn'),
      a('Receita'),
      a('Reembolsos'),
    ],
    rows,
    a('Nenhuma assinatura ainda.'),
  )}`,
  { icon: 'chart', tag: 'ECO' },
)}`,
      a('Saúde da operação comercial: disputas, webhooks, vínculos e receita por moeda.'),
    );
  });

  // ───────────────────────────── Clientes ─────────────────────────────
  app.get(`${BASE}/customers`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const q = String((req.query as { q?: unknown }).q ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 120);
    const status = String((req.query as { status?: unknown }).status ?? '');
    const rows = await db.query<{
      id: string;
      stripe_customer_id: string;
      email_normalized: string | null;
      link_status: string;
      user_id: string | null;
      user_email: string | null;
      subs: string;
    }>(
      `select c.id, c.stripe_customer_id, c.email_normalized, c.link_status, c.user_id,
              (select email from user_emails where user_id = c.user_id and is_primary) as user_email,
              (select count(*) from billing_subscriptions s where s.customer_id = c.id) as subs
         from billing_customers c
        where c.livemode = $1
          and ($2 = '' or c.email_normalized like '%' || $2 || '%' or c.stripe_customer_id = $2)
          and ($3 = '' or c.link_status = $3)
        order by c.updated_at desc limit 200`,
      [livemode, q, status],
    );
    const canLink = can(s.roles, 'customer_link');
    const body = rows.map((r) => [
      mono(r.stripe_customer_id),
      e(r.email_normalized ?? '—'),
      statusPill(r.link_status),
      r.user_email ? e(r.user_email) : '<span class="hint">—</span>',
      e(String(r.subs)),
      canLink
        ? `<div class="row-actions">${rowAction(
            s,
            r.link_status === 'linked' ? a('Trocar vínculo') : a('Vincular'),
            `${BASE}/customers/${e(r.id)}/link`,
            `${field(`em-${e(r.id)}`, a('E-mail do GamePro ID'), `<input id="em-${e(r.id)}" name="email" type="email" required maxlength="254">`)}
${field(`rs-${e(r.id)}`, a('Justificativa'), `<input id="rs-${e(r.id)}" name="reason" required minlength="10" maxlength="300">`)}`,
          )}${
            r.link_status === 'linked'
              ? rowAction(
                  s,
                  a('Desvincular'),
                  `${BASE}/customers/${e(r.id)}/unlink`,
                  field(
                    `ru-${e(r.id)}`,
                    a('Justificativa'),
                    `<input id="ru-${e(r.id)}" name="reason" required minlength="10" maxlength="300">`,
                  ),
                  'danger',
                )
              : ''
          }</div>`
        : '',
    ]);
    return render(
      reply,
      req,
      s,
      'billing.customers',
      a('Clientes'),
      `${filterBar(
        `${field('f-q', a('Buscar (e-mail ou cus_)'), `<input id="f-q" name="q" value="${e(q)}" autocomplete="off">`, 'grow')}
${field(
  'f-status',
  a('Vínculo'),
  select(
    'f-status',
    'status',
    [
      ['', a('todos')],
      ...['linked', 'pending', 'conflict', 'unlinked'].map((v): [string, string] => [
        v,
        statusText(v),
      ]),
    ],
    status,
  ),
)}`,
      )}
${hudCard(
  a('Clientes da Stripe'),
  table(
    [
      a('Cliente Stripe'),
      a('E-mail na Stripe'),
      a('Vínculo'),
      a('GamePro ID'),
      a('Assinaturas'),
      '',
    ],
    body,
  ),
  { icon: 'users', tag: 'ROSTER' },
)}`,
      a('Clientes da Stripe e a conta GamePro ID a que cada um está ligado.'),
    );
  });

  const reasonSchema = z.string().trim().min(10).max(300);
  const uuidSchema = z.uuid();

  app.post(`${BASE}/customers/:id/link`, async (req, reply) => {
    const g = await guardPost(req, reply, 'customer_link');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const reason = reasonSchema.safeParse(g.body.reason);
    const email = z.email().safeParse(g.body.email);
    if (!id.success || !reason.success || !email.success)
      return back(reply, '/customers', { err: a('Dados inválidos.') });
    const userId = await userByEmail(email.data);
    if (!userId) return back(reply, '/customers', { err: a('Nenhum GamePro ID com esse e-mail.') });
    const done = await db.transaction(async (tx) => {
      const rows = await tx.query(
        `update billing_customers set user_id = $2, link_status = 'linked', updated_at = now()
          where id = $1 and livemode = $3 returning id`,
        [id.data, userId, livemode],
      );
      if (!rows.length) return false;
      await tx.query(
        `insert into billing_customer_links (customer_id, user_id, method, status, actor_user_id, reason)
         values ($1, $2, 'admin', 'linked', $3, $4)`,
        [id.data, userId, g.session.user.id, reason.data],
      );
      const subs = await tx.query<{ stripe_subscription_id: string }>(
        'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
        [id.data],
      );
      for (const sub of subs)
        await syncSubscriptionGrants(
          tx,
          sub.stripe_subscription_id,
          `admin_link:${g.session.user.id}`,
        );
      return true;
    });
    await adminAudit(
      g.session,
      req,
      'billing.customer.link',
      { type: 'billing_customer', id: id.data },
      done ? 'success' : 'failure',
      { user: userId, reason: reason.data },
    );
    return back(
      reply,
      '/customers',
      done ? { ok: a('Cliente vinculado.') } : { err: a('Cliente não encontrado.') },
    );
  });

  app.post(`${BASE}/customers/:id/unlink`, async (req, reply) => {
    const g = await guardPost(req, reply, 'customer_link');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!id.success || !reason.success)
      return back(reply, '/customers', { err: a('Dados inválidos.') });
    await db.transaction(async (tx) => {
      await tx.query(
        `update billing_customers set user_id = null, link_status = 'unlinked', updated_at = now()
          where id = $1 and livemode = $2`,
        [id.data, livemode],
      );
      await tx.query(
        `insert into billing_customer_links (customer_id, method, status, actor_user_id, reason)
         values ($1, 'admin', 'unlinked', $2, $3)`,
        [id.data, g.session.user.id, reason.data],
      );
      const subs = await tx.query<{ stripe_subscription_id: string }>(
        'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
        [id.data],
      );
      for (const sub of subs)
        await syncSubscriptionGrants(
          tx,
          sub.stripe_subscription_id,
          `admin_unlink:${g.session.user.id}`,
        );
    });
    await adminAudit(
      g.session,
      req,
      'billing.customer.unlink',
      { type: 'billing_customer', id: id.data },
      'success',
      { reason: reason.data },
    );
    return back(reply, '/customers', { ok: a('Cliente desvinculado; direitos revogados.') });
  });

  // ───────────────────────────── Assinaturas ─────────────────────────────
  app.get(`${BASE}/subscriptions`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const status = String((req.query as { access?: unknown }).access ?? '');
    const origin = String((req.query as { origin?: unknown }).origin ?? '');
    const rows = await db.query<{
      stripe_subscription_id: string;
      stripe_status: string;
      access_status: string;
      financial_status: string;
      currency: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean;
      dispute_hold: boolean;
      origin: string;
      email: string | null;
    }>(
      `select s.stripe_subscription_id, s.stripe_status, s.access_status, s.financial_status, s.currency,
              s.current_period_end, s.cancel_at_period_end, s.dispute_hold, s.origin,
              coalesce((select email from user_emails where user_id = c.user_id and is_primary), c.email_normalized) as email
         from billing_subscriptions s join billing_customers c on c.id = s.customer_id
        where s.livemode = $1 and ($2 = '' or s.access_status = $2) and ($3 = '' or s.origin = $3)
        order by s.updated_at desc limit 300`,
      [livemode, status, origin],
    );
    const body = rows.map((r) => [
      `<a class="mono-id" href="${BASE}/subscriptions/${e(r.stripe_subscription_id)}">${e(r.stripe_subscription_id)}</a>`,
      r.email ? e(r.email) : '<span class="hint">—</span>',
      statusPill(r.stripe_status),
      statusPill(r.financial_status),
      r.dispute_hold ? pill(a('retida por disputa'), 'danger') : statusPill(r.access_status),
      e(r.currency?.toUpperCase() ?? '—'),
      `<span class="when">${e(dt(r.current_period_end))}</span>${r.cancel_at_period_end ? `<br>${pill(a('cancela no fim'), 'warn')}` : ''}`,
      e(statusText(r.origin)),
    ]);
    return render(
      reply,
      req,
      s,
      'billing.subscriptions',
      a('Assinaturas'),
      `${filterBar(
        `${field(
          'f-access',
          a('Acesso'),
          select(
            'f-access',
            'access',
            [
              ['', a('todos')],
              ...['active', 'grace', 'suspended', 'ended', 'none'].map((v): [string, string] => [
                v,
                statusText(v),
              ]),
            ],
            status,
          ),
        )}
${field(
  'f-origin',
  a('Origem'),
  select(
    'f-origin',
    'origin',
    [
      ['', a('todas')],
      ...['core', 'stripe', 'legacy_wordpress'].map((v): [string, string] => [v, statusText(v)]),
    ],
    origin,
  ),
)}`,
      )}
${hudCard(
  a('Assinaturas'),
  table(
    [
      a('Assinatura'),
      a('Cliente'),
      a('Stripe'),
      a('Financeiro'),
      a('Acesso'),
      a('Moeda'),
      a('Período até'),
      a('Origem'),
    ],
    body,
  ),
  { icon: 'card', tag: 'LOADOUT' },
)}`,
      a('Clique numa assinatura para ver itens, faturas, histórico e ações.'),
    );
  });

  const subIdSchema = z.string().regex(/^sub_[A-Za-z0-9]+$/);

  app.get(`${BASE}/subscriptions/:id`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const id = subIdSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return reply.code(404).send({ error: 'not_found' });
    const [sub] = await db.query<Record<string, string | boolean | null>>(
      `select s.*, c.stripe_customer_id, c.link_status,
              (select email from user_emails where user_id = c.user_id and is_primary) as user_email
         from billing_subscriptions s join billing_customers c on c.id = s.customer_id
        where s.stripe_subscription_id = $1 and s.livemode = $2`,
      [id.data, livemode],
    );
    if (!sub) return reply.code(404).send({ error: 'not_found' });
    const items = await db.query<{
      stripe_price_id: string;
      stripe_product_id: string;
      quantity: number;
    }>(
      'select stripe_price_id, stripe_product_id, quantity from billing_subscription_items where stripe_subscription_id = $1',
      [id.data],
    );
    const hist = await db.query<Record<string, string | null>>(
      `select occurred_at, from_stripe_status, to_stripe_status, from_access_status, to_access_status, stripe_event_id
         from billing_subscription_history where stripe_subscription_id = $1 order by id desc limit 50`,
      [id.data],
    );
    const grants = await db.query<Record<string, string | null>>(
      `select app_key, entitlement_key, status, ends_at from entitlement_grants
        where source_type = 'subscription' and source_id = $1 order by app_key`,
      [id.data],
    );
    const invoices = await db.query<Record<string, string | null>>(
      `select stripe_invoice_id, status, currency, amount_due, amount_paid, created_at from billing_invoices
        where stripe_subscription_id = $1 order by created_at desc limit 50`,
      [id.data],
    );
    const manage = can(s.roles, 'subscription_manage');
    const actionLabel = (x: string) =>
      x === 'cancel_at_period_end'
        ? a('Cancelar no fim do período')
        : x === 'resume'
          ? a('Desfazer cancelamento')
          : a('Cancelar agora');
    const actions = manage
      ? hudCard(
          a('Ações'),
          `<p class="hint">${e(a('Executadas na Stripe; o estado local muda pelo webhook. Justificativa obrigatória.'))}</p><div class="row-actions">${[
            'cancel_at_period_end',
            'resume',
            'cancel_now',
          ]
            .map((x) =>
              rowAction(
                s,
                actionLabel(x),
                `${BASE}/subscriptions/${e(id.data)}/${x}`,
                field(
                  `r-${x}`,
                  a('Justificativa'),
                  `<input id="r-${x}" name="reason" required minlength="10" maxlength="300">`,
                ),
                x === 'cancel_now' ? 'danger' : 'default',
              ),
            )
            .join('')}</div>`,
          { icon: 'bolt', tag: 'UTILITY' },
        )
      : '';
    const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
    return render(
      reply,
      req,
      s,
      'billing.subscriptions',
      a('Assinatura'),
      `${statTiles([
        { icon: 'card', label: a('Stripe'), value: statusPill(str(sub.stripe_status)) },
        { icon: 'receipt', label: a('Financeiro'), value: statusPill(str(sub.financial_status)) },
        {
          icon: 'key',
          label: a('Acesso'),
          value: sub.dispute_hold
            ? pill(a('retida por disputa'), 'danger')
            : statusPill(str(sub.access_status)),
        },
        {
          icon: 'clock',
          label: a('Período até'),
          value: `<span class="st-sub">${e(dt(str(sub.current_period_end)))}${sub.cancel_at_period_end ? ` · ${e(a('cancelamento agendado'))}` : ''}</span>`,
        },
      ])}
${hudCard(
  a('Dados'),
  `<dl class="kv">
<dt>${e(a('Assinatura'))}</dt><dd>${mono(id.data)}</dd>
<dt>${e(a('Cliente'))}</dt><dd>${mono(str(sub.stripe_customer_id))} ${statusPill(str(sub.link_status))} ${e(String(sub.user_email ?? ''))}</dd>
<dt>${e(a('Carência até'))}</dt><dd>${e(dt(str(sub.grace_until)))}</dd>
<dt>${e(a('Origem'))}</dt><dd>${e(statusText(str(sub.origin)))}${sub.imported_at ? ` · ${e(a('importada em {date}', { date: dt(str(sub.imported_at)) }))}` : ''}</dd>
</dl>`,
  { icon: 'id', tag: 'INTEL' },
)}
${actions}
${hudCard(
  a('Itens'),
  table(
    [a('Preço'), a('Produto'), a('Qtd.')],
    items.map((i) => [mono(i.stripe_price_id), mono(i.stripe_product_id), String(i.quantity)]),
  ),
  { icon: 'layers' },
)}
${hudCard(
  a('Acessos'),
  table(
    [a('App'), a('Direito'), a('Status'), a('Até')],
    grants.map((g) => [
      e(g.app_key ?? ''),
      `<code class="mono-id">${e(g.entitlement_key ?? '')}</code>`,
      statusPill(g.status),
      e(dt(g.ends_at)),
    ]),
  ),
  { icon: 'key' },
)}
${hudCard(
  a('Faturas'),
  table(
    [a('Fatura'), a('Status'), a('Devido'), a('Pago'), a('Data')],
    invoices.map((i) => [
      mono(i.stripe_invoice_id),
      statusPill(i.status),
      e(money(i.amount_due, i.currency)),
      e(money(i.amount_paid, i.currency)),
      `<span class="when">${e(dt(i.created_at))}</span>`,
    ]),
  ),
  { icon: 'receipt' },
)}
${hudCard(
  a('Histórico'),
  table(
    [a('Quando'), a('Stripe'), a('Acesso'), a('Evento')],
    hist.map((h) => [
      `<span class="when">${e(dt(h.occurred_at))}</span>`,
      e(
        `${h.from_stripe_status ? statusText(h.from_stripe_status) : '∅'} → ${statusText(h.to_stripe_status)}`,
      ),
      e(
        `${h.from_access_status ? statusText(h.from_access_status) : '∅'} → ${statusText(h.to_access_status)}`,
      ),
      mono(h.stripe_event_id),
    ]),
  ),
  { icon: 'clock', tag: 'DEMO' },
)}
<div class="page-actions"><a class="btn btn-ghost" href="${BASE}/subscriptions">${e(a('← Voltar para assinaturas'))}</a></div>`,
      e(id.data),
    );
  });

  for (const action of ['cancel_at_period_end', 'resume', 'cancel_now'] as const) {
    app.post(`${BASE}/subscriptions/:id/${action}`, async (req, reply) => {
      const g = await guardPost(req, reply, 'subscription_manage');
      if (!g) return reply;
      const id = subIdSchema.safeParse((req.params as { id: string }).id);
      const reason = reasonSchema.safeParse(g.body.reason);
      const path = id.success ? `/subscriptions/${id.data}` : '/subscriptions';
      if (!id.success || !reason.success)
        return back(reply, path, { err: a('Justificativa obrigatória (10+ caracteres).') });
      const stripe = stripeOr(reply, path);
      if (!stripe) return reply;
      const [owned] = await db.query(
        'select 1 from billing_subscriptions where stripe_subscription_id = $1 and livemode = $2',
        [id.data, livemode],
      );
      if (!owned) return back(reply, '/subscriptions', { err: a('Assinatura não encontrada.') });
      try {
        const result =
          action === 'cancel_now'
            ? await stripe.del(`/v1/subscriptions/${id.data}`)
            : await stripe.post(`/v1/subscriptions/${id.data}`, {
                cancel_at_period_end: action === 'cancel_at_period_end',
                metadata: { gamepro_last_admin_action: action },
              });
        // Aplica a resposta da Stripe já (o webhook confirma depois; eventos mais antigos não regridem).
        await db.transaction((tx) =>
          applySubscription(
            tx,
            {
              id: `admin_${action}`,
              type: `admin.${action}`,
              livemode,
              created: Math.floor(Date.now() / 1000),
            },
            result,
            { graceDays: opts.graceDays, now: () => new Date() },
          ),
        );
        await adminAudit(
          g.session,
          req,
          `billing.subscription.${action}`,
          { type: 'stripe_subscription', id: id.data },
          'success',
          { reason: reason.data },
        );
        return back(reply, path, { ok: a('Feito na Stripe.') });
      } catch (err) {
        await adminAudit(
          g.session,
          req,
          `billing.subscription.${action}`,
          { type: 'stripe_subscription', id: id.data },
          'failure',
          { reason: reason.data, error: err instanceof Error ? err.message : 'erro' },
        );
        return back(reply, path, {
          err: a('Stripe recusou: {msg}', { msg: err instanceof Error ? err.message : 'erro' }),
        });
      }
    });
  }

  // ───────────────────────────── Catálogo e políticas ─────────────────────────────
  app.get(`${BASE}/catalog`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const prices = await db.query<{
      stripe_price_id: string;
      name: string;
      currency: string;
      unit_amount: string | null;
      recurring_interval: string | null;
      active: boolean;
      checkout_enabled: boolean;
    }>(
      `select pr.stripe_price_id, p.name, pr.currency, pr.unit_amount, pr.recurring_interval, pr.active, pr.checkout_enabled
         from billing_prices pr join billing_products p using (stripe_product_id)
        where pr.livemode = $1 order by p.name, pr.currency, pr.recurring_interval`,
      [livemode],
    );
    const policies = await db.query<{
      id: string;
      stripe_product_id: string;
      app_key: string;
      entitlement_key: string;
      active: boolean;
    }>(
      `select id, stripe_product_id, app_key, entitlement_key, active from billing_access_policies
        where livemode = $1 and entitlement_key <> $2 order by stripe_product_id, app_key`,
      [livemode, RETIRED_BONUS_ENTITLEMENT],
    );
    const cat = can(s.roles, 'catalog');
    const mode = livemode ? 'Live' : a('Teste');
    const appOptions: [string, string][] = [
      ['cs2pro', 'CS2 INSIGHTS'],
      ['academy', 'Academy'],
      ['community', 'Community'],
    ];
    return render(
      reply,
      req,
      s,
      'billing.catalog',
      a('Planos e acessos'),
      `${
        cat
          ? `<div class="page-actions">${quickPost(s, `${BASE}/catalog/sync`, '', a('Sincronizar com a Stripe'), 'btn')}</div>`
          : ''
      }
${hudCard(
  a('Preços ({mode})', { mode }),
  `<p class="hint">${e(a('Só preços recorrentes ativos na Stripe podem ser postos à venda no GamePro ID.'))}</p>${table(
    [
      a('Preço'),
      a('Produto'),
      a('Moeda'),
      a('Valor'),
      a('Ciclo'),
      a('Ativo na Stripe'),
      a('À venda'),
      '',
    ],
    prices.map((p) => [
      mono(p.stripe_price_id),
      e(p.name),
      e(p.currency.toUpperCase()),
      `<strong>${e(money(p.unit_amount, p.currency))}</strong>`,
      e(
        p.recurring_interval === 'month'
          ? a('mensal')
          : p.recurring_interval === 'year'
            ? a('anual')
            : (p.recurring_interval ?? a('avulso')),
      ),
      yesNo(p.active),
      p.checkout_enabled ? pill(a('à venda'), 'ok') : pill(a('fora de venda'), 'muted'),
      cat && p.active && p.recurring_interval
        ? quickPost(
            s,
            `${BASE}/catalog/prices/${e(p.stripe_price_id)}`,
            `<input type="hidden" name="enabled" value="${p.checkout_enabled ? 'false' : 'true'}">`,
            p.checkout_enabled ? a('Retirar da venda') : a('Pôr à venda'),
            p.checkout_enabled ? 'btn btn-ghost btn-sm' : 'btn btn-sm',
          )
        : '',
    ]),
  )}`,
  { icon: 'layers', tag: 'BUY ZONE' },
)}
${hudCard(
  a('Políticas de acesso (produto → app)'),
  `${table(
    [a('Produto'), a('App'), a('Direito'), a('Ativa'), ''],
    policies.map((p) => [
      mono(p.stripe_product_id),
      e(p.app_key),
      `<code class="mono-id">${e(p.entitlement_key)}</code>`,
      yesNo(p.active),
      cat
        ? quickPost(
            s,
            `${BASE}/catalog/policies/${e(p.id)}`,
            `<input type="hidden" name="active" value="${p.active ? 'false' : 'true'}">`,
            p.active ? a('Desativar') : a('Ativar'),
          )
        : '',
    ]),
  )}${
    cat
      ? `<h3 class="sub-title">${e(a('Adicionar política ({mode})', { mode }))}</h3>${formGrid(
          s,
          `${BASE}/catalog/policies`,
          `${field('pol-product', a('Produto (prod_…)'), '<input id="pol-product" name="product" required pattern="prod_[A-Za-z0-9]+">')}
${field('pol-app', a('App'), select('pol-app', 'app', appOptions, 'cs2pro'))}
${field('pol-ent', a('Direito'), '<input id="pol-ent" name="entitlement" required value="all_access" pattern="[a-z0-9][a-z0-9_.\\-]{1,63}">')}`,
          a('Adicionar política'),
        )}`
      : ''
  }`,
  { icon: 'key', tag: 'ACCESS' },
)}`,
      a('Preços sincronizados da Stripe e quais apps cada produto libera.'),
    );
  });

  app.post(`${BASE}/catalog/sync`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const stripe = stripeOr(reply, '/catalog');
    if (!stripe) return reply;
    const r = await syncCatalog(db, stripe);
    await adminAudit(
      g.session,
      req,
      'billing.catalog.sync',
      { type: 'catalog', id: livemode ? 'live' : 'test' },
      'success',
      r,
    );
    return back(reply, '/catalog', {
      ok: a('Sincronizado: {products} produtos, {prices} preços.', {
        products: r.products,
        prices: r.prices,
      }),
    });
  });

  app.post(`${BASE}/catalog/prices/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^price_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/catalog', { err: a('Preço inválido.') });
    const enabled = g.body.enabled === 'true';
    const rows = await db.query(
      `update billing_prices set checkout_enabled = $2 where stripe_price_id = $1 and livemode = $3
         and (not $2 or (active and recurring_interval is not null)) returning 1`,
      [id.data, enabled, livemode],
    );
    await adminAudit(
      g.session,
      req,
      'billing.catalog.price_checkout',
      { type: 'stripe_price', id: id.data },
      rows.length ? 'success' : 'failure',
      { enabled },
    );
    return back(
      reply,
      '/catalog',
      rows.length
        ? { ok: enabled ? a('Preço à venda.') : a('Preço retirado da venda.') }
        : { err: a('Preço não pode ser vendido.') },
    );
  });

  app.post(`${BASE}/catalog/policies`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const parsed = z
      .object({
        product: z.string().regex(/^prod_[A-Za-z0-9]+$/),
        app: z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/),
        entitlement: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,63}$/),
      })
      .safeParse(g.body);
    if (!parsed.success) return back(reply, '/catalog', { err: a('Dados inválidos.') });
    // A política nasce no modo do ambiente: em produção (Live) nunca existe política de teste.
    await db.query(
      `insert into billing_access_policies (stripe_product_id, app_key, entitlement_key, livemode)
       values ($1, $2, $3, $4)
       on conflict (stripe_product_id, app_key, entitlement_key, livemode, (coalesce(recurring_interval, '*')))
       do update set active = true`,
      [parsed.data.product, parsed.data.app, parsed.data.entitlement, livemode],
    );
    await adminAudit(
      g.session,
      req,
      'billing.policy.upsert',
      { type: 'billing_access_policy', id: parsed.data.product },
      'success',
      parsed.data,
    );
    return back(reply, '/catalog', {
      ok: a(
        'Política salva. Assinaturas existentes são reavaliadas na próxima mudança ou reconciliação.',
      ),
    });
  });

  app.post(`${BASE}/catalog/policies/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/catalog', { err: a('Política inválida.') });
    const active = g.body.active === 'true';
    const [pol] = await db.query<{ stripe_product_id: string }>(
      'update billing_access_policies set active = $2 where id = $1 and livemode = $3 returning stripe_product_id',
      [id.data, active, livemode],
    );
    if (pol) {
      await db.transaction(async (tx) => {
        const subs = await tx.query<{ stripe_subscription_id: string }>(
          'select distinct stripe_subscription_id from billing_subscription_items where stripe_product_id = $1',
          [pol.stripe_product_id],
        );
        for (const sub of subs)
          await syncSubscriptionGrants(tx, sub.stripe_subscription_id, `policy:${id.data}`);
      });
    }
    await adminAudit(
      g.session,
      req,
      'billing.policy.toggle',
      { type: 'billing_access_policy', id: id.data },
      pol ? 'success' : 'failure',
      { active },
    );
    return back(
      reply,
      '/catalog',
      pol
        ? { ok: a('Política atualizada e direitos reavaliados.') }
        : { err: a('Política não encontrada.') },
    );
  });

  // ───────────────────────────── Planos GamePro ─────────────────────────────
  // O plano é do GamePro; os preços da Stripe se ligam a ele e o Admin escolhe as plataformas incluídas.
  const statusLabel = (st: string) =>
    st === 'active'
      ? pill(a('ativo'), 'ok')
      : st === 'draft'
        ? pill(a('rascunho'), 'warn')
        : pill(a('inativo'), 'muted');

  app.get(`${BASE}/plans`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const plans = await listPlans(db, livemode);
    return render(
      reply,
      req,
      s,
      'billing.plans',
      a('Planos GamePro'),
      hudCard(
        a('Planos GamePro'),
        table(
          [a('Plano'), 'Slug', a('Status'), a('Preços'), a('Assinantes ativos'), ''],
          plans.map((p) => [
            `<strong>${e(p.name)}</strong>`,
            `<code class="mono-id">${e(p.slug)}</code>`,
            statusLabel(p.status),
            String(p.prices),
            String(p.subscribers),
            `<a class="btn btn-ghost btn-sm" href="${BASE}/plans/${e(p.id)}">${e(a('Abrir'))}</a>`,
          ]),
        ),
        { icon: 'layers', tag: 'LOADOUT' },
      ),
      a('Planos do GamePro: preços da Stripe ligados ao plano e plataformas que ele libera.'),
    );
  });

  app.get(`${BASE}/plans/:id`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const plan = id.success ? (await listPlans(db, livemode)).find((p) => p.id === id.data) : null;
    if (!id.success || !plan) return back(reply, '/plans', { err: a('Plano não encontrado.') });
    const [benefits, apps, prices, hist] = await Promise.all([
      planBenefits(db, plan.id),
      db.query<{ app_key: string; name: string; launch_status: string }>(
        `select app_key, name, launch_status from billing_applications where active order by sort_order, app_key`,
      ),
      db.query<{
        stripe_price_id: string;
        currency: string;
        unit_amount: string | null;
        recurring_interval: string | null;
        nickname: string | null;
        active: boolean;
        checkout_enabled: boolean;
      }>(
        `select pr.stripe_price_id, pr.currency, pr.unit_amount, pr.recurring_interval, pr.nickname, pr.active,
                pr.checkout_enabled
           from gamepro_plan_prices pp join billing_prices pr on pr.stripe_price_id = pp.stripe_price_id
          where pp.plan_id = $1 and pp.livemode = $2
          order by pr.recurring_interval, pr.currency, pr.unit_amount`,
        [plan.id, livemode],
      ),
      planHistory(db, plan.id),
    ]);
    const cat = can(s.roles, 'catalog');
    const included = new Set(
      benefits
        .filter((b) => b.active && b.entitlement_key === ALL_ACCESS && !b.recurring_interval)
        .map((b) => b.app_key),
    );
    const other = benefits.filter(
      (b) =>
        b.entitlement_key !== RETIRED_BONUS_ENTITLEMENT &&
        (b.entitlement_key !== ALL_ACCESS || b.recurring_interval),
    );
    const mode = livemode ? 'Live' : a('Teste');
    const platformsForm = `<form method="post" action="${BASE}/plans/${e(plan.id)}/platforms" class="plan-platforms">${hidden(s)}
${apps
  .map(
    (ap) =>
      `<label class="check"><input type="checkbox" name="apps" value="${e(ap.app_key)}"${included.has(ap.app_key) ? ' checked' : ''}${cat ? '' : ' disabled'}> ${e(ap.name)} <span class="hint">(${e(ap.app_key)} · ${e(ap.launch_status)})</span></label>`,
  )
  .join('\n')}
${cat ? `<button class="btn" type="submit">${e(a('Salvar plataformas'))}</button>` : ''}</form>`;
    return render(
      reply,
      req,
      s,
      'billing.plans',
      plan.name,
      `${hudCard(
        a('Plataformas incluídas'),
        `<p class="hint">${e(a('Mudar plataformas recalcula os direitos de quem assina; preço e assinatura na Stripe não mudam.'))}</p>${platformsForm}`,
        { icon: 'key', tag: 'ACCESS' },
      )}
${
  other.length
    ? hudCard(
        a('Benefícios específicos'),
        table(
          [a('App'), a('Direito'), a('Ciclo'), a('Ativa'), ''],
          other.map((b) => [
            e(b.app_key),
            `<code class="mono-id">${e(b.entitlement_key)}</code>`,
            e(
              b.recurring_interval === 'year'
                ? a('Só ciclo anual')
                : b.recurring_interval === 'month'
                  ? a('mensal')
                  : '—',
            ),
            yesNo(b.active),
            cat
              ? quickPost(
                  s,
                  `${BASE}/plans/${e(plan.id)}/benefits/${e(b.id)}`,
                  `<input type="hidden" name="active" value="${b.active ? 'false' : 'true'}">`,
                  b.active ? a('Desativar') : a('Ativar'),
                )
              : '',
          ]),
        ),
        { icon: 'crown', tag: 'BONUS' },
      )
    : ''
}
${hudCard(
  a('Preços do plano ({mode})', { mode }),
  table(
    [a('Preço'), a('Mercado'), a('Valor'), a('Ciclo'), a('Ativo na Stripe'), a('À venda')],
    prices.map((p) => [
      mono(p.stripe_price_id),
      e(p.nickname ?? '—'),
      `<strong>${e(money(p.unit_amount, p.currency))}</strong>`,
      e(
        p.recurring_interval === 'month'
          ? a('mensal')
          : p.recurring_interval === 'year'
            ? a('anual')
            : '—',
      ),
      yesNo(p.active),
      p.checkout_enabled ? pill(a('à venda'), 'ok') : pill(a('fora de venda'), 'muted'),
    ]),
  ),
  { icon: 'layers', tag: 'BUY ZONE' },
)}
${
  cat
    ? hudCard(
        a('Dados do plano'),
        formGrid(
          s,
          `${BASE}/plans/${e(plan.id)}`,
          `${field('plan-name', a('Nome'), `<input id="plan-name" name="name" required maxlength="80" value="${e(plan.name)}">`)}
${field('plan-desc', a('Descrição'), `<input id="plan-desc" name="description" maxlength="500" value="${e(plan.description ?? '')}">`)}
${field(
  'plan-status',
  a('Status'),
  select(
    'plan-status',
    'status',
    [
      ['active', a('ativo')],
      ['inactive', a('inativo')],
      ['draft', a('rascunho')],
    ],
    plan.status,
  ),
)}`,
          a('Salvar'),
        ),
        { icon: 'sliders', tag: 'CONFIG' },
      )
    : ''
}
${hudCard(
  a('Histórico do plano'),
  table(
    [a('Quando'), a('Quem'), a('Ação'), a('Detalhes')],
    hist.map((h) => [
      dt(h.created_at),
      mono(h.actor),
      e(h.action),
      `<code class="mono-id">${e(JSON.stringify(h.detail))}</code>`,
    ]),
  ),
  { icon: 'clock', tag: 'LOG' },
)}`,
      `${plan.slug} · ${plan.subscribers} ${a('Assinantes ativos').toLowerCase()}`,
    );
  });

  app.post(`${BASE}/plans/:id/platforms`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/plans', { err: a('Plano não encontrado.') });
    const raw = (g.body as Record<string, unknown>).apps;
    const list = z
      .array(z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/))
      .max(32)
      .safeParse(raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
    if (!list.success) return back(reply, `/plans/${id.data}`, { err: a('Dados inválidos.') });
    const r = await setPlanPlatforms(db, id.data, list.data, g.session.user.id);
    await adminAudit(
      g.session,
      req,
      'billing.plan.platforms',
      { type: 'gamepro_plan', id: id.data },
      r ? 'success' : 'failure',
      { apps: list.data, subscriptions: r?.subscriptions ?? 0 },
    );
    if (!r) return back(reply, '/plans', { err: a('Plano não encontrado.') });
    return back(reply, `/plans/${id.data}`, {
      ok: r.changed
        ? a('Plataformas atualizadas. {n} assinaturas reavaliadas.', { n: r.subscriptions })
        : a('Nada mudou.'),
    });
  });

  app.post(`${BASE}/plans/:id/benefits/:benefit`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const params = req.params as { id: string; benefit: string };
    const id = uuidSchema.safeParse(params.id);
    const benefit = uuidSchema.safeParse(params.benefit);
    if (!id.success || !benefit.success)
      return back(reply, '/plans', { err: a('Plano não encontrado.') });
    const active = g.body.active === 'true';
    const ok = await toggleBenefit(db, id.data, benefit.data, active, g.session.user.id);
    await adminAudit(
      g.session,
      req,
      'billing.plan.benefit',
      { type: 'gamepro_plan', id: id.data },
      ok ? 'success' : 'failure',
      { benefit: benefit.data, active },
    );
    return back(
      reply,
      `/plans/${id.data}`,
      ok
        ? { ok: a('Benefício atualizado e assinantes reavaliados.') }
        : { err: a('Plano não encontrado.') },
    );
  });

  app.post(`${BASE}/plans/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(500).optional(),
        status: z.enum(['draft', 'active', 'inactive']),
      })
      .safeParse(g.body);
    if (!id.success) return back(reply, '/plans', { err: a('Plano não encontrado.') });
    if (!parsed.success) return back(reply, `/plans/${id.data}`, { err: a('Dados inválidos.') });
    const ok = await updatePlan(
      db,
      id.data,
      {
        name: parsed.data.name,
        description: parsed.data.description ? parsed.data.description : null,
        status: parsed.data.status,
      },
      g.session.user.id,
    );
    await adminAudit(
      g.session,
      req,
      'billing.plan.update',
      { type: 'gamepro_plan', id: id.data },
      ok ? 'success' : 'failure',
      parsed.data,
    );
    return back(
      reply,
      `/plans/${id.data}`,
      ok ? { ok: a('Plano atualizado.') } : { err: a('Plano não encontrado.') },
    );
  });

  // ───────────────────────────── Cupons ─────────────────────────────
  app.get(`${BASE}/coupons`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const coupons = await db.query<Record<string, string | number | boolean | null>>(
      `select c.*, (select string_agg(p.code || case when p.active then '' else ' (inativo)' end, ', ')
                      from billing_promotion_codes p where p.stripe_coupon_id = c.stripe_coupon_id) as codes
         from billing_coupons c where c.livemode = $1 order by c.created_at desc`,
      [livemode],
    );
    const promos = await db.query<{
      stripe_promotion_code_id: string;
      code: string;
      active: boolean;
    }>(
      'select stripe_promotion_code_id, code, active from billing_promotion_codes where livemode = $1 order by created_at desc',
      [livemode],
    );
    const manage = can(s.roles, 'coupons');
    const durationText = (d: string, months: unknown) =>
      d === 'once'
        ? a('uma vez')
        : d === 'forever'
          ? a('para sempre')
          : a('{n} meses', { n: String(months ?? '?') });
    return render(
      reply,
      req,
      s,
      'billing.coupons',
      a('Cupons e códigos promocionais'),
      `${hudCard(
        a('Cupons'),
        table(
          [
            a('Cupom'),
            a('Nome'),
            a('Desconto'),
            a('Duração'),
            a('Limite'),
            a('Validade'),
            a('Códigos'),
          ],
          coupons.map((c) => [
            mono(String(c.stripe_coupon_id)),
            e(String(c.name ?? '')),
            `<strong>${
              c.percent_off
                ? `${e(String(c.percent_off))}%`
                : e(money(c.amount_off as string, c.currency as string))
            }</strong>`,
            e(durationText(String(c.duration), c.duration_in_months)),
            e(String(c.max_redemptions ?? '∞')),
            e(dt(c.redeem_by as string | null)),
            e(String(c.codes ?? '')),
          ]),
          a('Nenhum cupom criado.'),
        ),
        { icon: 'tag', tag: 'DROP' },
      )}
${
  manage
    ? `${hudCard(
        a('Novo cupom (criado na Stripe)'),
        formGrid(
          s,
          `${BASE}/coupons`,
          `${field('c-name', a('Nome'), '<input id="c-name" name="name" required maxlength="40">')}
${field('c-code', a('Código promocional'), '<input id="c-code" name="code" required pattern="[A-Za-z0-9_\\-]{3,40}" placeholder="EX: GAMEPRO10">')}
${field(
  'c-kind',
  a('Tipo'),
  select(
    'c-kind',
    'kind',
    [
      ['percent', a('percentual')],
      ['amount', a('valor fixo')],
    ],
    'percent',
  ),
)}
${field('c-value', a('Percentual ou valor (centavos)'), '<input id="c-value" name="value" required inputmode="numeric" pattern="[0-9]+(\\.[0-9]{1,2})?">')}
${field('c-cur', a('Moeda (só valor fixo)'), '<input id="c-cur" name="currency" maxlength="3" pattern="[a-zA-Z]{3}" placeholder="BRL">')}
${field(
  'c-dur',
  a('Duração'),
  select(
    'c-dur',
    'duration',
    [
      ['once', a('uma vez')],
      ['repeating', a('por alguns meses')],
      ['forever', a('para sempre')],
    ],
    'once',
  ),
)}
${field('c-months', a('Meses (se por alguns meses)'), '<input id="c-months" name="months" inputmode="numeric" pattern="[0-9]*">')}
${field('c-max', a('Limite de usos'), '<input id="c-max" name="max" inputmode="numeric" pattern="[0-9]*">')}
${field('c-until', a('Válido até'), '<input id="c-until" name="redeem_by" type="date">')}`,
          a('Criar cupom'),
        ),
        { icon: 'userPlus', tag: 'NEW' },
      )}
${hudCard(
  a('Códigos promocionais'),
  table(
    [a('Código'), a('Ativo'), ''],
    promos.map((p) => [
      `<code class="mono-id">${e(p.code)}</code>`,
      yesNo(p.active),
      quickPost(
        s,
        `${BASE}/coupons/promo/${e(p.stripe_promotion_code_id)}`,
        `<input type="hidden" name="active" value="${p.active ? 'false' : 'true'}">`,
        p.active ? a('Desativar') : a('Ativar'),
      ),
    ]),
    a('Nenhum código criado.'),
  ),
  { icon: 'key' },
)}`
    : ''
}`,
      a('Descontos criados na Stripe e os códigos que os clientes digitam no checkout.'),
    );
  });

  app.post(`${BASE}/coupons`, async (req, reply) => {
    const g = await guardPost(req, reply, 'coupons');
    if (!g) return reply;
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(40),
        kind: z.enum(['percent', 'amount']),
        value: z.string().regex(/^\d+(\.\d{1,2})?$/),
        currency: z.string().optional(),
        duration: z.enum(['once', 'repeating', 'forever']),
        months: z.string().optional(),
        max: z.string().optional(),
        redeem_by: z.string().optional(),
        code: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/),
      })
      .safeParse(g.body);
    if (!parsed.success) return back(reply, '/coupons', { err: a('Dados inválidos.') });
    const d = parsed.data;
    const value = Number(d.value);
    const currency = (d.currency ?? '').toLowerCase();
    if (d.kind === 'percent' && !(value > 0 && value <= 100))
      return back(reply, '/coupons', { err: a('Percentual entre 0 e 100.') });
    if (
      d.kind === 'amount' &&
      (!/^[a-z]{3}$/.test(currency) || !Number.isInteger(value) || value <= 0)
    )
      return back(reply, '/coupons', {
        err: a('Valor fixo exige inteiro em unidade mínima e moeda.'),
      });
    const months = d.duration === 'repeating' ? Number(d.months) : null;
    if (d.duration === 'repeating' && !(months && months > 0))
      return back(reply, '/coupons', { err: a('Informe os meses.') });
    const max = d.max ? Number(d.max) : null;
    const redeemBy = d.redeem_by
      ? Math.floor(new Date(`${d.redeem_by}T23:59:59Z`).getTime() / 1000)
      : null;
    if (redeemBy !== null && (!Number.isFinite(redeemBy) || redeemBy * 1000 < Date.now()))
      return back(reply, '/coupons', { err: a('Validade no passado.') });
    const stripe = stripeOr(reply, '/coupons');
    if (!stripe) return reply;
    try {
      const coupon = await stripe.post('/v1/coupons', {
        name: d.name,
        duration: d.duration,
        ...(months ? { duration_in_months: months } : {}),
        ...(d.kind === 'percent' ? { percent_off: value } : { amount_off: value, currency }),
        ...(max ? { max_redemptions: max } : {}),
        ...(redeemBy ? { redeem_by: redeemBy } : {}),
        metadata: { created_by: g.session.user.id },
      });
      const promo = await stripe.post('/v1/promotion_codes', {
        coupon: String(coupon.id),
        code: d.code,
        ...(max ? { max_redemptions: max } : {}),
        ...(redeemBy ? { expires_at: redeemBy } : {}),
      });
      await db.transaction(async (tx) => {
        await tx.query(
          `insert into billing_coupons (stripe_coupon_id, livemode, name, percent_off, amount_off, currency, duration,
              duration_in_months, max_redemptions, redeem_by, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict do nothing`,
          [
            String(coupon.id),
            livemode,
            d.name,
            d.kind === 'percent' ? value : null,
            d.kind === 'amount' ? value : null,
            d.kind === 'amount' ? currency : null,
            d.duration,
            months,
            max,
            redeemBy ? new Date(redeemBy * 1000) : null,
            g.session.user.id,
          ],
        );
        await tx.query(
          `insert into billing_promotion_codes (stripe_promotion_code_id, stripe_coupon_id, livemode, code, max_redemptions,
              expires_at, created_by) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing`,
          [
            String(promo.id),
            String(coupon.id),
            livemode,
            d.code,
            max,
            redeemBy ? new Date(redeemBy * 1000) : null,
            g.session.user.id,
          ],
        );
      });
      await adminAudit(
        g.session,
        req,
        'billing.coupon.create',
        { type: 'stripe_coupon', id: String(coupon.id) },
        'success',
        { code: d.code, kind: d.kind, value, duration: d.duration },
      );
      return back(reply, '/coupons', { ok: a('Cupom {code} criado.', { code: d.code }) });
    } catch (err) {
      await adminAudit(
        g.session,
        req,
        'billing.coupon.create',
        { type: 'stripe_coupon', id: d.code },
        'failure',
        { error: err instanceof Error ? err.message : 'erro' },
      );
      return back(reply, '/coupons', {
        err: a('Stripe recusou: {msg}', { msg: err instanceof Error ? err.message : 'erro' }),
      });
    }
  });

  app.post(`${BASE}/coupons/promo/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'coupons');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^promo_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/coupons', { err: a('Código inválido.') });
    const stripe = stripeOr(reply, '/coupons');
    if (!stripe) return reply;
    const active = g.body.active === 'true';
    await stripe.post(`/v1/promotion_codes/${id.data}`, { active });
    await db.query(
      'update billing_promotion_codes set active = $2, updated_at = now() where stripe_promotion_code_id = $1',
      [id.data, active],
    );
    await adminAudit(
      g.session,
      req,
      'billing.promotion_code.toggle',
      { type: 'stripe_promotion_code', id: id.data },
      'success',
      { active },
    );
    return back(reply, '/coupons', { ok: active ? a('Código ativado.') : a('Código desativado.') });
  });

  // ───────────────────────────── Financeiro e reembolsos ─────────────────────────────
  app.get(`${BASE}/finance`, async (req, reply) => {
    const s = await guard(req, reply, 'finance');
    if (!s) return reply;
    const invoices = await db.query<Record<string, string | null>>(
      `select i.stripe_invoice_id, i.status, i.currency, i.amount_due, i.amount_paid, i.created_at, i.stripe_subscription_id,
              i.stripe_charge_id, i.stripe_payment_intent_id,
              (select coalesce(sum(amount), 0) from billing_refund_requests r where r.stripe_invoice_id = i.stripe_invoice_id and r.status <> 'failed') as refunded
         from billing_invoices i where i.livemode = $1 order by i.created_at desc limit 200`,
      [livemode],
    );
    const requests = await db.query<Record<string, string | null>>(
      `select r.created_at, r.stripe_invoice_id, r.amount, r.currency, r.status, r.justification, r.stripe_refund_id,
              (select email from user_emails where user_id = r.requested_by and is_primary) as admin
         from billing_refund_requests r order by r.created_at desc limit 100`,
    );
    const refunds = await db.query<Record<string, string | null>>(
      `select stripe_refund_id, status, currency, amount, reason, stripe_subscription_id, created_at
         from billing_refunds where livemode = $1 order by created_at desc limit 100`,
      [livemode],
    );
    const sales = await salesBySource(db, livemode);
    const canRefund = can(s.roles, 'refund');
    return render(
      reply,
      req,
      s,
      'billing.finance',
      a('Faturas e reembolsos'),
      `${hudCard(
        a('Vendas por canal (90 dias)'),
        sales.length
          ? table(
              [
                a('Canal'),
                a('Campanha'),
                a('Abriram o pagamento'),
                a('Testes iniciados'),
                a('Em teste agora'),
                a('Pagantes'),
                a('Recebido'),
              ],
              sales.map((r) => [
                e(r.medium === 'none' ? r.source : `${r.source} / ${r.medium}`),
                e(r.campaign ?? ''),
                String(r.checkouts),
                String(r.trials),
                String(r.inTrial),
                String(r.paying),
                e(r.revenue.map((m) => money(String(m.amount), m.currency)).join(' + ') || '—'),
              ]),
            )
          : `<p class="hint">${e(a('Nenhuma venda com canal registrado ainda.'))}</p>`,
        { icon: 'receipt' },
      )}
${alertBox('info', a('Reembolsos nunca são automáticos: exigem função de administrador de cobrança, justificativa e ficam auditados.'))}
${hudCard(
  a('Faturas'),
  table(
    [
      a('Fatura'),
      a('Assinatura'),
      a('Status'),
      a('Devido'),
      a('Pago'),
      a('Reembolsado'),
      a('Data'),
      '',
    ],
    invoices.map((i) => {
      const paid = Number(i.amount_paid ?? 0);
      const left = paid - Number(i.refunded ?? 0);
      return [
        mono(i.stripe_invoice_id),
        mono(i.stripe_subscription_id),
        statusPill(i.status),
        e(money(i.amount_due, i.currency)),
        e(money(i.amount_paid, i.currency)),
        e(money(i.refunded, i.currency)),
        `<span class="when">${e(dt(i.created_at))}</span>`,
        canRefund && left > 0 && (i.stripe_charge_id || i.stripe_payment_intent_id)
          ? rowAction(
              s,
              a('Reembolsar'),
              `${BASE}/invoices/${e(i.stripe_invoice_id ?? '')}/refund`,
              `${field(`ra-${e(i.stripe_invoice_id ?? '')}`, a('Valor em centavos (máx. {max})', { max: left }), `<input id="ra-${e(i.stripe_invoice_id ?? '')}" name="amount" required inputmode="numeric" pattern="[0-9]+" value="${left}">`)}
${field(`rj-${e(i.stripe_invoice_id ?? '')}`, a('Justificativa'), `<input id="rj-${e(i.stripe_invoice_id ?? '')}" name="justification" required minlength="10" maxlength="1000">`)}`,
              'danger',
            )
          : '',
      ];
    }),
  ),
  { icon: 'receipt', tag: 'BANK' },
)}
${hudCard(
  a('Pedidos de reembolso'),
  table(
    [
      a('Quando'),
      a('Fatura'),
      a('Valor'),
      a('Status'),
      a('Por'),
      a('Justificativa'),
      a('Reembolso'),
    ],
    requests.map((r) => [
      `<span class="when">${e(dt(r.created_at))}</span>`,
      mono(r.stripe_invoice_id),
      e(money(r.amount, r.currency)),
      statusPill(r.status),
      e(r.admin ?? ''),
      e(r.justification ?? ''),
      mono(r.stripe_refund_id),
    ]),
  ),
  { icon: 'note' },
)}
${hudCard(
  a('Reembolsos na Stripe'),
  table(
    [a('Reembolso'), a('Status'), a('Valor'), a('Motivo'), a('Assinatura'), a('Data')],
    refunds.map((r) => [
      mono(r.stripe_refund_id),
      statusPill(r.status),
      e(money(r.amount, r.currency)),
      e(r.reason ?? ''),
      mono(r.stripe_subscription_id),
      `<span class="when">${e(dt(r.created_at))}</span>`,
    ]),
  ),
  { icon: 'refresh' },
)}`,
      a('Faturas pagas, pedidos de reembolso da equipe e reembolsos registrados na Stripe.'),
    );
  });

  app.post(`${BASE}/invoices/:id/refund`, async (req, reply) => {
    const g = await guardPost(req, reply, 'refund');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^in_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    const amount = z.coerce.number().int().positive().safeParse(g.body.amount);
    const justification = z.string().trim().min(10).max(1000).safeParse(g.body.justification);
    if (!id.success || !amount.success || !justification.success)
      return back(reply, '/finance', {
        err: a('Valor e justificativa (10+ caracteres) são obrigatórios.'),
      });
    const stripe = stripeOr(reply, '/finance');
    if (!stripe) return reply;
    const [inv] = await db.query<{
      amount_paid: string;
      currency: string;
      stripe_charge_id: string | null;
      stripe_payment_intent_id: string | null;
      refunded: string;
    }>(
      `select amount_paid, currency, stripe_charge_id, stripe_payment_intent_id,
              (select coalesce(sum(amount), 0) from billing_refund_requests r
                where r.stripe_invoice_id = i.stripe_invoice_id and r.status <> 'failed') as refunded
         from billing_invoices i where stripe_invoice_id = $1 and livemode = $2 for update`,
      [id.data, livemode],
    );
    if (!inv || (!inv.stripe_charge_id && !inv.stripe_payment_intent_id))
      return back(reply, '/finance', { err: a('Fatura sem pagamento reembolsável.') });
    if (amount.data > Number(inv.amount_paid) - Number(inv.refunded))
      return back(reply, '/finance', { err: a('Valor acima do saldo reembolsável.') });
    const [request] = await db.query<{ id: string }>(
      `insert into billing_refund_requests (stripe_invoice_id, amount, currency, justification, requested_by)
       values ($1, $2, $3, $4, $5) returning id`,
      [id.data, amount.data, inv.currency, justification.data, g.session.user.id],
    );
    const requestId = request?.id ?? '';
    try {
      const refund = await stripe.post(
        '/v1/refunds',
        {
          ...(inv.stripe_payment_intent_id
            ? { payment_intent: inv.stripe_payment_intent_id }
            : { charge: inv.stripe_charge_id }),
          amount: amount.data,
          reason: 'requested_by_customer',
          metadata: { gamepro_refund_request: requestId, gamepro_admin: g.session.user.id },
        },
        `refund-${requestId}`,
      );
      await db.query(
        `update billing_refund_requests set status = 'succeeded', stripe_refund_id = $2, updated_at = now() where id = $1`,
        [requestId, String(refund.id)],
      );
      await adminAudit(
        g.session,
        req,
        'billing.refund',
        { type: 'stripe_invoice', id: id.data },
        'success',
        {
          amount: amount.data,
          currency: inv.currency,
          refund: String(refund.id),
          justification: justification.data,
        },
      );
      return back(reply, '/finance', {
        ok: a('Reembolso {id} criado na Stripe.', { id: String(refund.id) }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'erro';
      await db.query(
        `update billing_refund_requests set status = 'failed', error = $2, updated_at = now() where id = $1`,
        [requestId, msg.slice(0, 300)],
      );
      await adminAudit(
        g.session,
        req,
        'billing.refund',
        { type: 'stripe_invoice', id: id.data },
        'failure',
        { amount: amount.data, error: msg },
      );
      return back(reply, '/finance', { err: a('Stripe recusou: {msg}', { msg }) });
    }
  });

  // ───────────────────────────── Disputas ─────────────────────────────
  app.get(`${BASE}/disputes`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const rows = await db.query<Record<string, string | boolean | null>>(
      `select d.*, s.dispute_hold from billing_disputes d
         left join billing_subscriptions s on s.stripe_subscription_id = d.stripe_subscription_id
        where d.livemode = $1 order by d.created_at desc limit 200`,
      [livemode],
    );
    const review = can(s.roles, 'dispute_review');
    return render(
      reply,
      req,
      s,
      'billing.disputes',
      a('Disputas e chargebacks'),
      `${alertBox('info', a('Disputa aberta suspende só os acessos da assinatura afetada. Restaurar exige revisão e nota.'))}
${hudCard(
  a('Disputas'),
  table(
    [
      a('Disputa'),
      a('Status'),
      a('Valor'),
      a('Motivo'),
      a('Assinatura'),
      a('Retenção'),
      a('Revisão'),
      '',
    ],
    rows.map((d) => [
      mono(String(d.stripe_dispute_id)),
      statusPill(String(d.status)),
      e(money(d.amount as string, d.currency as string)),
      e(String(d.reason ?? '')),
      d.stripe_subscription_id
        ? `<a class="mono-id" href="${BASE}/subscriptions/${e(String(d.stripe_subscription_id))}">${e(String(d.stripe_subscription_id))}</a>`
        : `<span class="hint">${e(a('sem fatura vinculada'))}</span>`,
      d.dispute_hold ? pill(a('acesso retido'), 'danger') : pill(a('não'), 'muted'),
      e(d.reviewed_at ? `${dt(d.reviewed_at as string)} · ${String(d.review_note ?? '')}` : '—'),
      review && d.dispute_hold
        ? rowAction(
            s,
            a('Restaurar acesso'),
            `${BASE}/disputes/${e(String(d.stripe_dispute_id))}/restore`,
            field(
              `dn-${e(String(d.stripe_dispute_id))}`,
              a('Nota da revisão'),
              `<input id="dn-${e(String(d.stripe_dispute_id))}" name="note" required minlength="10" maxlength="500">`,
            ),
          )
        : '',
    ]),
    a('Nenhuma disputa. Ótimo sinal.'),
  ),
  { icon: 'alert', tag: 'CLUTCH' },
)}`,
    );
  });

  app.post(`${BASE}/disputes/:id/restore`, async (req, reply) => {
    const g = await guardPost(req, reply, 'dispute_review');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^(dp|du)_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    const note = z.string().trim().min(10).max(500).safeParse(g.body.note);
    if (!id.success || !note.success)
      return back(reply, '/disputes', { err: a('Nota obrigatória (10+ caracteres).') });
    const ok = await db.transaction(async (tx) => {
      const [d] = await tx.query<{ stripe_subscription_id: string | null }>(
        `update billing_disputes set reviewed_by = $2, reviewed_at = now(), review_note = $3, updated_at = now()
          where stripe_dispute_id = $1 and livemode = $4 returning stripe_subscription_id`,
        [id.data, g.session.user.id, note.data, livemode],
      );
      if (!d?.stripe_subscription_id) return false;
      await tx.query(
        'update billing_subscriptions set dispute_hold = false, updated_at = now() where stripe_subscription_id = $1',
        [d.stripe_subscription_id],
      );
      await syncSubscriptionGrants(tx, d.stripe_subscription_id, `dispute_review:${id.data}`);
      return true;
    });
    await adminAudit(
      g.session,
      req,
      'billing.dispute.restore',
      { type: 'billing_dispute', id: id.data },
      ok ? 'success' : 'failure',
      { note: note.data },
    );
    return back(
      reply,
      '/disputes',
      ok ? { ok: a('Acesso restaurado.') } : { err: a('Disputa sem assinatura vinculada.') },
    );
  });

  // ───────────────────────────── Entitlements ─────────────────────────────
  app.get(`${BASE}/entitlements`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const q = String((req.query as { email?: unknown }).email ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 254);
    const rows = q
      ? await db.query<Record<string, string | null>>(
          `select g.id, g.app_key, g.entitlement_key, g.source_type, g.source_id, g.status, g.starts_at, g.ends_at
             from entitlement_grants g join user_emails ue on ue.user_id = g.user_id and ue.email_normalized = $1
            order by g.app_key, g.created_at desc`,
          [q],
        )
      : await db.query<Record<string, string | null>>(
          `select g.id, g.app_key, g.entitlement_key, g.source_type, g.source_id, g.status, g.starts_at, g.ends_at,
                  (select email from user_emails where user_id = g.user_id and is_primary) as email
             from entitlement_grants g order by g.updated_at desc limit 200`,
        );
    const manual = can(s.roles, 'entitlements_manual');
    return render(
      reply,
      req,
      s,
      'billing.entitlements',
      a('Acessos concedidos'),
      `${filterBar(field('f-email', a('E-mail do GamePro ID'), `<input id="f-email" name="email" type="search" value="${e(q)}" autocomplete="off">`, 'grow'))}
${hudCard(
  q ? a('Acessos de {email}', { email: q }) : a('Últimos acessos'),
  table(
    [
      a('App'),
      a('Direito'),
      a('Origem'),
      a('Status'),
      a('Início'),
      a('Fim'),
      ...(q ? [] : [a('Membro')]),
      '',
    ],
    rows.map((r) => [
      e(r.app_key ?? ''),
      `<code class="mono-id">${e(r.entitlement_key ?? '')}</code>`,
      `${e(statusText(r.source_type))}<br><span class="hint mono">${e(r.source_id ?? '')}</span>`,
      statusPill(r.status),
      `<span class="when">${e(dt(r.starts_at))}</span>`,
      `<span class="when">${e(dt(r.ends_at))}</span>`,
      ...(q ? [] : [e(r.email ?? '')]),
      manual && r.source_type === 'manual' && (r.status === 'active' || r.status === 'grace')
        ? rowAction(
            s,
            a('Revogar'),
            `${BASE}/entitlements/${e(r.id ?? '')}/revoke`,
            field(
              `er-${e(r.id ?? '')}`,
              a('Justificativa'),
              `<input id="er-${e(r.id ?? '')}" name="reason" required minlength="10" maxlength="300">`,
            ),
            'danger',
          )
        : '',
    ]),
  ),
  { icon: 'key', tag: 'LOADOUT' },
)}
${
  manual
    ? hudCard(
        a('Conceder acesso manual (cortesia, parceiro, suporte)'),
        formGrid(
          s,
          `${BASE}/entitlements`,
          `${field('g-email', a('E-mail do GamePro ID'), '<input id="g-email" name="email" type="email" required>')}
${field(
  'g-app',
  a('App'),
  select(
    'g-app',
    'app',
    [
      ['cs2pro', 'CS2 INSIGHTS'],
      ['academy', 'Academy'],
      ['community', 'Community'],
    ],
    'cs2pro',
  ),
)}
${field('g-ent', a('Direito'), '<input id="g-ent" name="entitlement" required value="all_access">')}
${field('g-end', a('Até (opcional)'), '<input id="g-end" name="ends_at" type="date">')}
${field('g-reason', a('Justificativa'), '<input id="g-reason" name="reason" required minlength="10" maxlength="300">', 'wide')}`,
          a('Conceder acesso'),
        ),
        { icon: 'userPlus', tag: 'NEW' },
      )
    : ''
}`,
      a('Quem tem acesso a cada app e por quê: assinatura, importação ou concessão manual.'),
    );
  });

  app.post(`${BASE}/entitlements`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const parsed = z
      .object({
        email: z.email(),
        app: z.enum(['cs2pro', 'academy', 'community']),
        entitlement: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,63}$/),
        ends_at: z.string().optional(),
        reason: reasonSchema,
      })
      .safeParse(g.body);
    if (!parsed.success) return back(reply, '/entitlements', { err: a('Dados inválidos.') });
    // A plataforma vem do registro central de aplicativos, não de uma lista no código.
    const [known] = await db.query<{ app_key: string }>(
      `select app_key from billing_applications where app_key = $1 and active`,
      [parsed.data.app],
    );
    if (!known) return back(reply, '/entitlements', { err: a('Dados inválidos.') });
    const userId = await userByEmail(parsed.data.email);
    if (!userId)
      return back(reply, '/entitlements', { err: a('Nenhum GamePro ID com esse e-mail.') });
    const ends = parsed.data.ends_at ? new Date(`${parsed.data.ends_at}T23:59:59Z`) : null;
    if (ends && (Number.isNaN(ends.getTime()) || ends.getTime() < Date.now()))
      return back(reply, '/entitlements', { err: a('Data final inválida.') });
    const sourceId = `${g.session.user.id}:${Date.now()}`;
    await db.transaction(async (tx) => {
      const [grant] = await tx.query<{ id: string }>(
        `insert into entitlement_grants (user_id, app_key, entitlement_key, source_type, source_id, status, ends_at)
         values ($1, $2, $3, 'manual', $4, 'active', $5) returning id`,
        [userId, parsed.data.app, parsed.data.entitlement, sourceId, ends],
      );
      await tx.query(
        `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, null, 'active', $2)`,
        [grant?.id ?? '', `manual:${g.session.user.id}: ${parsed.data.reason}`],
      );
      await enqueueEntitlementsEvent(tx, userId, [parsed.data.app]);
    });
    await adminAudit(
      g.session,
      req,
      'entitlement.grant_manual',
      { type: 'user', id: userId },
      'success',
      {
        app: parsed.data.app,
        entitlement: parsed.data.entitlement,
        ends_at: ends?.toISOString() ?? null,
        reason: parsed.data.reason,
      },
    );
    return back(reply, '/entitlements', { ok: a('Direito concedido.') });
  });

  app.post(`${BASE}/entitlements/:id/revoke`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!id.success || !reason.success)
      return back(reply, '/entitlements', { err: a('Justificativa obrigatória.') });
    const ok = await db.transaction(async (tx) => {
      const [row] = await tx.query<{ status: string; user_id: string; app_key: string }>(
        `update entitlement_grants set status = 'revoked', updated_at = now()
          where id = $1 and source_type = 'manual' and status in ('active', 'grace')
          returning (select status from entitlement_grants where id = $1) as status, user_id, app_key`,
        [id.data],
      );
      if (!row) return false;
      await enqueueEntitlementsEvent(tx, row.user_id, [row.app_key]);
      await tx.query(
        `insert into entitlement_history (grant_id, from_status, to_status, reason) values ($1, 'active', 'revoked', $2)`,
        [id.data, `manual:${g.session.user.id}: ${reason.data}`],
      );
      return true;
    });
    await adminAudit(
      g.session,
      req,
      'entitlement.revoke_manual',
      { type: 'entitlement_grant', id: id.data },
      ok ? 'success' : 'failure',
      { reason: reason.data },
    );
    return back(
      reply,
      '/entitlements',
      ok
        ? { ok: a('Direito revogado.') }
        : { err: a('Só concessões manuais ativas podem ser revogadas aqui.') },
    );
  });

  // ───────────────────────────── Revisões (Missão 3.0) ─────────────────────────────
  const REVIEW_KINDS: Record<string, () => string> = {
    duplicate_subscription: () => a('Assinaturas duplicadas'),
    duplicate_customer_email: () => a('Mesmo e-mail em vários clientes'),
    same_payment_method: () => a('Mesmo método de pagamento'),
    lost_dispute: () => a('Disputa no período atual'),
    owner_excluded: () => a('Ignorada por decisão do proprietário'),
    identity_pending: () => a('Vínculo de identidade pendente'),
    sync_problem: () => a('Problema de sincronização'),
    webhook_failed: () => a('Webhook não processado'),
  };
  const reviewStatus = (st: string) =>
    st === 'open'
      ? pill(a('aberta'), 'warn')
      : st === 'acknowledged'
        ? pill(a('em análise'), 'warn')
        : st === 'resolved'
          ? pill(a('resolvida'), 'ok')
          : pill(a('ignorada pelo proprietário'), 'muted');

  app.get(`${BASE}/reviews`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const q = req.query as { status?: unknown; kind?: unknown };
    const status = typeof q.status === 'string' && q.status ? q.status : 'pending';
    const kind = typeof q.kind === 'string' && q.kind in REVIEW_KINDS ? q.kind : '';
    const rows = await db.query<{
      id: string;
      kind: string;
      title: string;
      details: Record<string, unknown>;
      status: string;
      decision_reason: string | null;
      decided_at: string | null;
      last_detected_at: string;
    }>(
      `select id, kind, title, details, status, decision_reason, decided_at, last_detected_at
         from billing_review_items
        where livemode = $1
          and ($2 = 'all' or ($2 = 'pending' and status in ('open', 'acknowledged')) or status = $2)
          and ($3 = '' or kind = $3)
        order by (status = 'open') desc, last_detected_at desc limit 300`,
      [livemode, status, kind],
    );
    const decide = can(s.roles, 'dispute_review');
    const list = (v: unknown) =>
      Array.isArray(v)
        ? v
            .map((x) => String(x))
            .map((x) =>
              x.startsWith('sub_')
                ? `<a class="mono-id" href="${BASE}/subscriptions/${e(x)}">${e(x)}</a>`
                : mono(x),
            )
            .join('<br>')
        : '';
    let webhookCard = '';
    if (can(s.roles, 'settings') && opts.rt.stripe && opts.rt.stripe.livemode === livemode) {
      try {
        const w = await checkCoreWebhook(opts.rt.stripe, opts.rt.issuer);
        webhookCard = hudCard(
          a('Webhook do Core na Stripe'),
          w.found
            ? `<p>${mono(w.endpointId)} · ${statusPill(w.status)} · ${e(
                w.missing.length
                  ? a('{n} eventos faltando: {list}', {
                      n: w.missing.length,
                      list: w.missing.join(', '),
                    })
                  : a('Todos os eventos tratados pelo Core estão assinados.'),
              )}</p>${
                w.missing.length
                  ? quickPost(
                      s,
                      `${BASE}/reviews/webhook-events`,
                      '',
                      a('Adicionar eventos faltantes'),
                      'btn btn-sm',
                    )
                  : ''
              }<p class="hint">${e(a('Só o endpoint do Core é alterado; outros endpoints (como o do WordPress) nunca são tocados.'))}</p>`
            : alertBox('error', a('Nenhum endpoint da Stripe aponta para o webhook do Core.')),
          { icon: 'bolt', tag: 'HOOK' },
        );
      } catch {
        webhookCard = alertBox('error', a('Não foi possível consultar os webhooks na Stripe.'));
      }
    }
    return render(
      reply,
      req,
      s,
      'billing.reviews',
      a('Revisões de cobrança'),
      `${alertBox('info', a('Detectar uma suspeita nunca cancela, reembolsa nem altera nada na Stripe. Cada item é revisado individualmente.'))}
${filterBar(
  `${field(
    'r-status',
    a('Situação'),
    select(
      'r-status',
      'status',
      [
        ['pending', a('Pendentes')],
        ['resolved', a('Resolvidas')],
        ['ignored_by_owner', a('Ignoradas pelo proprietário')],
        ['all', a('Todas')],
      ],
      status,
    ),
  )}${field(
    'r-kind',
    a('Tipo'),
    select(
      'r-kind',
      'kind',
      [
        ['', a('Todos')],
        ...Object.entries(REVIEW_KINDS).map(([k, f]): [string, string] => [k, f()]),
      ],
      kind,
    ),
  )}`,
)}
${webhookCard}
${hudCard(
  a('Itens de revisão'),
  table(
    [
      a('Tipo'),
      a('Motivo'),
      a('Assinaturas'),
      a('Clientes'),
      a('Situação'),
      a('Detectado'),
      a('Decisão'),
      '',
    ],
    rows.map((r) => [
      e(REVIEW_KINDS[r.kind]?.() ?? r.kind),
      `${e(r.title)}${r.details.oldest ? `<br><span class="hint">${e(a('Mais antiga: {id}', { id: String(r.details.oldest) }))}</span>` : ''}${
        Array.isArray(r.details.excluded) && r.details.excluded.length
          ? `<br><span class="hint">${e(a('Ignorada pelo proprietário: {id}', { id: r.details.excluded.map(String).join(', ') }))}</span>`
          : ''
      }`,
      list(r.details.subscriptions),
      list(r.details.customers),
      reviewStatus(r.status),
      `<span class="when">${e(dt(r.last_detected_at))}</span>`,
      e(r.decided_at ? `${dt(r.decided_at)} · ${r.decision_reason ?? ''}` : '—'),
      decide && (r.status === 'open' || r.status === 'acknowledged')
        ? rowAction(
            s,
            a('Registrar decisão'),
            `${BASE}/reviews/${e(r.id)}/decide`,
            `${field(
              `rv-st-${e(r.id)}`,
              a('Situação'),
              select(
                `rv-st-${e(r.id)}`,
                'status',
                [
                  ['acknowledged', a('Em análise')],
                  ['resolved', a('Resolvida')],
                ],
                'resolved',
              ),
            )}${field(
              `rv-${e(r.id)}`,
              a('Justificativa'),
              `<input id="rv-${e(r.id)}" name="reason" required minlength="10" maxlength="500">`,
            )}`,
          )
        : '',
    ]),
    a('Nenhum item de revisão.'),
  ),
  { icon: 'alert', tag: 'REVIEW' },
)}`,
      a('Duplicidades, disputas, vínculos pendentes e falhas que precisam de um olhar humano.'),
    );
  });

  app.post(`${BASE}/reviews/:id/decide`, async (req, reply) => {
    const g = await guardPost(req, reply, 'dispute_review');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const st = z.enum(['acknowledged', 'resolved']).safeParse(g.body.status);
    const reason = z.string().trim().min(10).max(500).safeParse(g.body.reason);
    if (!id.success || !st.success || !reason.success)
      return back(reply, '/reviews', { err: a('Justificativa obrigatória (10+ caracteres).') });
    const rows = await db.query(
      `update billing_review_items set status = $2, decision_reason = $3, decided_by = $4, decided_at = now(),
              updated_at = now()
        where id = $1 and livemode = $5 and status in ('open', 'acknowledged') returning id`,
      [id.data, st.data, reason.data, g.session.user.id, livemode],
    );
    await adminAudit(
      g.session,
      req,
      'billing.review.decide',
      { type: 'billing_review_item', id: id.data },
      rows.length ? 'success' : 'failure',
      { status: st.data, reason: reason.data },
    );
    return back(
      reply,
      '/reviews',
      rows.length ? { ok: a('Decisão registrada.') } : { err: a('Item não encontrado.') },
    );
  });

  app.post(`${BASE}/reviews/webhook-events`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const stripe = stripeOr(reply, '/reviews');
    if (!stripe) return reply;
    try {
      const r = await addMissingCoreEvents(stripe, opts.rt.issuer);
      await adminAudit(
        g.session,
        req,
        'billing.webhook.add_events',
        { type: 'stripe_webhook_endpoint', id: r.endpointId ?? 'none' },
        'success',
        { added: r.added },
      );
      return back(reply, '/reviews', {
        ok: a('{n} eventos adicionados ao webhook do Core.', { n: r.added.length }),
      });
    } catch {
      await adminAudit(
        g.session,
        req,
        'billing.webhook.add_events',
        { type: 'stripe_webhook_endpoint', id: 'core' },
        'failure',
      );
      return back(reply, '/reviews', { err: a('Não foi possível atualizar o webhook na Stripe.') });
    }
  });

  // ───────────────────────────── Revisão de acesso legado ─────────────────────────────
  const decisionPill = (d: string, until: string | null) =>
    d === 'granted' && until
      ? pill(a('liberação manual até {date}', { date: dt(until) }), 'ok')
      : d === 'granted'
        ? pill(a('liberação manual sem limite'), 'ok')
        : d === 'paused'
          ? pill(a('liberação pausada'), 'warn')
          : d === 'granted_temporary'
            ? pill(a('acesso temporário até {date}', { date: dt(until) }), 'ok')
            : d === 'denied'
              ? pill(a('não conceder'), 'danger')
              : d === 'revoked'
                ? pill(a('concessão revogada'), 'muted')
                : pill(a('pendente'), 'warn');
  const maskEmail = (v: string | null) => {
    if (!v) return '—';
    const [u = '', d = ''] = v.split('@');
    return `${u.slice(0, 2)}***@${d}`;
  };
  const totals = (t: unknown) =>
    t && typeof t === 'object'
      ? Object.entries(t as Record<string, number>)
          .map(([cur, cents]) => money(cents, cur))
          .join(' + ') || '—'
      : '—';

  app.get(`${BASE}/legacy-access`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const rows = await db.query<{
      id: string;
      user_id: string;
      public_id: string;
      email: string | null;
      user_status: string;
      origin: string;
      category: string;
      stripe_summary: Record<string, unknown>;
      refreshed_at: string | null;
      decision: string;
      decision_until: string | null;
      decided_at: string | null;
      core_link: string | null;
      access: string | null;
    }>(
      `select r.id, r.user_id, u.public_id, u.status as user_status, r.origin, r.category, r.stripe_summary,
              r.refreshed_at, r.decision, r.decision_until, r.decided_at,
              (select email from user_emails where user_id = r.user_id and is_primary) as email,
              (select string_agg(distinct link_status, ',') from billing_customers c where c.user_id = r.user_id) as core_link,
              (select string_agg(distinct g.app_key || ':' || g.source_type, ', ')
                 from entitlement_grants g where g.user_id = r.user_id and g.status in ('active', 'grace')) as access
         from billing_access_reviews r join users u on u.id = r.user_id
        order by (r.decision = 'pending') desc, r.category, u.public_id`,
    );
    const manual = can(s.roles, 'entitlements_manual');
    const showEmail = can(s.roles, 'customer_link');
    const counts = rows.reduce<Record<string, number>>((acc, r) => {
      acc[r.decision] = (acc[r.decision] ?? 0) + 1;
      return acc;
    }, {});
    const actions = (r: (typeof rows)[number]) => {
      if (!manual) return '';
      const reason = (p: string) =>
        field(
          `${p}-${e(r.id)}`,
          a('Justificativa'),
          `<input id="${p}-${e(r.id)}" name="reason" required minlength="10" maxlength="300">`,
        );
      const act = `${BASE}/legacy-access/${e(r.id)}/decide`;
      const hiddenDecision = (d: string) => `<input type="hidden" name="decision" value="${d}">`;
      const cycleSelect = field(
        `lc-${e(r.id)}`,
        a('Ciclo'),
        select(
          `lc-${e(r.id)}`,
          'cycle',
          [
            ['unlimited', a('Sem limite')],
            ['year', a('Um ano')],
            ['month', a('Um mês')],
            ['week', a('Uma semana')],
          ],
          'unlimited',
        ),
      );
      const live = r.decision === 'granted' || r.decision === 'granted_temporary';
      return [
        r.decision !== 'paused'
          ? rowAction(
              s,
              live ? a('Renovar liberação') : a('Conceder All Access'),
              act,
              `${hiddenDecision('granted')}${cycleSelect}${reason('lg')}`,
            )
          : '',
        r.decision !== 'paused'
          ? rowAction(
              s,
              a('Acesso temporário'),
              act,
              `${hiddenDecision('granted_temporary')}${field(`lu-${e(r.id)}`, a('Até'), `<input id="lu-${e(r.id)}" name="until" type="date" required>`)}${reason('lt')}`,
            )
          : '',
        live ? rowAction(s, a('Pausar'), act, `${hiddenDecision('paused')}${reason('lp')}`) : '',
        r.decision === 'paused'
          ? rowAction(s, a('Retomar'), act, `${hiddenDecision('resumed')}${reason('lm')}`)
          : '',
        r.decision === 'pending' || r.decision === 'revoked'
          ? rowAction(
              s,
              a('Não conceder'),
              act,
              `${hiddenDecision('denied')}${reason('ld')}`,
              'danger',
            )
          : '',
        live || r.decision === 'paused'
          ? rowAction(
              s,
              a('Revogar concessão'),
              act,
              `${hiddenDecision('revoked')}${reason('lr')}`,
              'danger',
            )
          : '',
        quickPost(
          s,
          `${BASE}/legacy-access/${e(r.id)}/send-reset`,
          '',
          a('Enviar redefinição de senha'),
        ),
        `<a class="btn btn-ghost btn-sm" href="/account/admin/members/${e(r.public_id)}">${e(a('Bloquear ou excluir'))}</a>`,
        quickPost(s, `${BASE}/legacy-access/${e(r.id)}/refresh`, '', a('Atualizar da Stripe')),
      ].join('');
    };
    return render(
      reply,
      req,
      s,
      'billing.legacy',
      a('Revisão de acesso legado'),
      `${alertBox('info', a('Contas do GamePro ID sem assinatura viva. Nenhuma recebe acesso automaticamente: cada decisão é individual, exige justificativa e nunca altera a Stripe.'))}
${statTiles([
  { icon: 'users', label: a('Contas em revisão'), value: String(rows.length) },
  { icon: 'clock', label: a('Pendentes'), value: String(counts.pending ?? 0), tone: 'warn' },
  {
    icon: 'key',
    label: a('Com concessão'),
    value: String((counts.granted ?? 0) + (counts.granted_temporary ?? 0)),
    tone: 'ok',
  },
  { icon: 'ban', label: a('Não conceder'), value: String(counts.denied ?? 0) },
])}
${hudCard(
  a('Contas'),
  table(
    [
      a('GamePro ID'),
      a('Cliente'),
      a('Assinaturas na Stripe'),
      a('Pagamentos'),
      a('Último pagamento'),
      a('Disputas / inadimplência'),
      a('Vínculo no Core'),
      a('Acesso atual'),
      a('Decisão'),
      '',
    ],
    rows.map((r) => {
      const sm = r.stripe_summary;
      const statuses = Array.isArray(sm.subscriptionStatuses)
        ? sm.subscriptionStatuses.map(String).join(', ')
        : '';
      return [
        `<a class="mono-id" href="${BASE}/legacy-access/${e(r.id)}">${e(r.public_id)}</a><br><span class="hint">${e(r.category)}</span>`,
        e(showEmail ? (r.email ?? '—') : maskEmail(r.email)),
        e(statuses || a('nenhuma')),
        `${e(String(sm.paidInvoices ?? 0))} · ${e(totals(sm.totalPaid))}`,
        `<span class="when">${e(dt(typeof sm.lastPayment === 'string' ? sm.lastPayment : null))}</span>`,
        `${e(String(sm.disputes ?? 0))}${sm.unpaid ? ` · ${pill(a('inadimplente'), 'danger')}` : ''}`,
        e(r.core_link ?? a('sem cliente no Core')),
        e(r.access ?? a('nenhum')),
        decisionPill(r.decision, r.decision_until),
        actions(r),
      ];
    }),
    a('Nenhuma conta em revisão.'),
  ),
  { icon: 'users', tag: 'LEGACY' },
)}
${
  manual
    ? hudCard(
        a('Adicionar contas à revisão'),
        formGrid(
          s,
          `${BASE}/legacy-access/add`,
          `${field('la-ids', a('GamePro IDs (um por linha)'), '<textarea id="la-ids" name="ids" rows="4" required></textarea>', 'wide')}
${field('la-origin', a('Origem'), '<input id="la-origin" name="origin" required minlength="3" maxlength="80" value="auditoria">')}`,
          a('Adicionar'),
        ),
        { icon: 'userPlus', tag: 'NEW' },
      )
    : ''
}`,
      a('Admin → Assinantes → Revisão de acesso legado'),
    );
  });

  app.get(`${BASE}/legacy-access/:id`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    const [r] = await db.query<{
      public_id: string;
      category: string;
      decision: string;
      decision_until: string | null;
    }>(
      `select u.public_id, r.category, r.decision, r.decision_until
         from billing_access_reviews r join users u on u.id = r.user_id where r.id = $1`,
      [id.data],
    );
    if (!r) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    const hist = await db.query<{
      action: string;
      reason: string | null;
      until: string | null;
      created_at: string;
      actor: string | null;
    }>(
      `select h.action, h.reason, h.until, h.created_at,
              (select email from user_emails where user_id = h.actor_user_id and is_primary) as actor
         from billing_access_review_history h where h.review_id = $1 order by h.created_at desc`,
      [id.data],
    );
    return render(
      reply,
      req,
      s,
      'billing.legacy',
      a('Histórico de decisões · {id}', { id: r.public_id }),
      `<p>${decisionPill(r.decision, r.decision_until)} · ${e(r.category)}</p>
${hudCard(
  a('Histórico de decisões'),
  table(
    [a('Quando'), a('Ação'), a('Até'), a('Administrador'), a('Justificativa')],
    hist.map((h) => [
      `<span class="when">${e(dt(h.created_at))}</span>`,
      e(h.action),
      e(h.until ? dt(h.until) : '—'),
      e(h.actor ?? a('sistema')),
      e(h.reason ?? ''),
    ]),
  ),
  { icon: 'clock', tag: 'LOG' },
)}
<p><a class="btn btn-ghost btn-sm" href="${BASE}/legacy-access">${e(a('Voltar'))}</a></p>`,
    );
  });

  app.post(`${BASE}/legacy-access/:id/decide`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const decision = z
      .enum(['granted', 'granted_temporary', 'denied', 'revoked', 'paused', 'resumed'])
      .safeParse(g.body.decision);
    const cycle = z
      .enum(['week', 'month', 'year', 'unlimited'])
      .safeParse(g.body.cycle ?? 'unlimited');
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!id.success || !decision.success || !reason.success)
      return back(reply, '/legacy-access', {
        err: a('Justificativa obrigatória (10+ caracteres).'),
      });
    let until: Date | null = null;
    if (decision.data === 'granted_temporary') {
      const raw = typeof g.body.until === 'string' ? g.body.until : '';
      until = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T23:59:59Z`) : null;
      if (!until || Number.isNaN(until.getTime()) || until.getTime() <= Date.now())
        return back(reply, '/legacy-access', { err: a('Data final inválida.') });
    }
    // Conta admin: acesso eterno e protegido — sem ciclo, pausa, revogação ou negação.
    const [rv] = await db.query<{ user_id: string }>(
      'select user_id from billing_access_reviews where id = $1',
      [id.data],
    );
    if (
      rv &&
      (decision.data !== 'granted' || (cycle.success && cycle.data !== 'unlimited')) &&
      (await rolesOf(db, rv.user_id)).includes('super_admin')
    ) {
      await adminAudit(
        g.session,
        req,
        `billing.legacy_access.${decision.data}`,
        { type: 'user', id: rv.user_id },
        'denied',
        { review: id.data, reason: 'admin_protected' },
      );
      return back(reply, `/legacy-access/${id.data}`, {
        err: a('Conta de administrador: protegida, não pode ser bloqueada nem perder acesso.'),
      });
    }
    const r = await db.transaction((tx) =>
      decideLegacyAccess(tx, {
        reviewId: id.data,
        decision: decision.data,
        reason: reason.data,
        until,
        actor: g.session.user.id,
        cycle: cycle.success ? cycle.data : 'unlimited',
      }),
    );
    await adminAudit(
      g.session,
      req,
      `billing.legacy_access.${decision.data}`,
      { type: 'user', id: r.userId ?? id.data },
      r.ok ? 'success' : 'failure',
      {
        review: id.data,
        reason: reason.data,
        until: until?.toISOString() ?? null,
        cycle: cycle.success ? cycle.data : null,
        error: r.error ?? null,
      },
    );
    return back(
      reply,
      '/legacy-access',
      r.ok
        ? { ok: a('Decisão registrada.') }
        : { err: a('Não foi possível registrar a decisão ({code}).', { code: r.error ?? 'erro' }) },
    );
  });

  app.post(`${BASE}/legacy-access/:id/send-reset`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    const [u] = await db.query<{
      user_id: string;
      email: string | null;
      locale: string;
      status: string;
    }>(
      `select r.user_id, u.status, coalesce(u.preferred_locale, 'pt-BR') as locale,
              (select email from user_emails where user_id = r.user_id and is_primary) as email
         from billing_access_reviews r join users u on u.id = r.user_id where r.id = $1`,
      [id.data],
    );
    if (!u?.email) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    if (u.status !== 'active')
      return back(reply, '/legacy-access', { err: a('Conta bloqueada: desbloqueie antes.') });
    const token = await issueToken(db, u.user_id, 'password_reset', req.ip);
    if (!token)
      return back(reply, '/legacy-access', { err: a('Limite de envios por hora atingido.') });
    await enqueueEmail(db, opts.ctx.mail, {
      userId: u.user_id,
      to: u.email,
      template: 'password_reset',
      locale: u.locale as Locale,
      vars: {
        url: `${opts.ctx.issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(u.locale)}`,
      },
    });
    await db.query(
      `insert into billing_access_review_history (review_id, action, actor_user_id) values ($1, 'password_reset_sent', $2)`,
      [id.data, g.session.user.id],
    );
    await adminAudit(
      g.session,
      req,
      'billing.legacy_access.send_reset',
      { type: 'user', id: u.user_id },
      'success',
    );
    return back(reply, '/legacy-access', { ok: a('E-mail de redefinição enviado.') });
  });

  app.post(`${BASE}/legacy-access/:id/refresh`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    const stripe = stripeOr(reply, '/legacy-access');
    if (!stripe) return reply;
    const [r] = await db.query<{ email: string | null }>(
      `select (select email from user_emails where user_id = r.user_id and is_primary) as email
         from billing_access_reviews r where r.id = $1`,
      [id.data],
    );
    if (!r?.email) return back(reply, '/legacy-access', { err: a('Item não encontrado.') });
    try {
      const summary = await summarizeStripeByEmail(stripe, r.email);
      await db.transaction(async (tx) => {
        await tx.query(
          `update billing_access_reviews set stripe_summary = $2, refreshed_at = now(), updated_at = now() where id = $1`,
          [id.data, JSON.stringify(summary)],
        );
        await tx.query(
          `insert into billing_access_review_history (review_id, action, actor_user_id) values ($1, 'refreshed', $2)`,
          [id.data, g.session.user.id],
        );
      });
      return back(reply, '/legacy-access', { ok: a('Dados atualizados da Stripe.') });
    } catch {
      return back(reply, '/legacy-access', { err: a('Não foi possível consultar a Stripe.') });
    }
  });

  app.post(`${BASE}/legacy-access/add`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const ids = String(g.body.ids ?? '')
      .split(/[\s,;]+/)
      .map((x) => x.trim())
      .filter((x) => /^[A-Za-z0-9]{6}$/.test(x))
      .slice(0, 200);
    const origin = z.string().trim().min(3).max(80).safeParse(g.body.origin);
    if (!ids.length || !origin.success)
      return back(reply, '/legacy-access', { err: a('Dados inválidos.') });
    let added = 0;
    await db.transaction(async (tx) => {
      for (const pid of ids) {
        const [row] = await tx.query<{ id: string }>(
          `insert into billing_access_reviews (user_id, origin, category)
           select u.id, $2, 'sem_assinatura_viva' from users u where u.public_id = $1
           on conflict (user_id) do nothing returning id`,
          [pid, origin.data],
        );
        if (!row) continue;
        added++;
        await tx.query(
          `insert into billing_access_review_history (review_id, action, reason, actor_user_id) values ($1, 'created', $2, $3)`,
          [row.id, origin.data, g.session.user.id],
        );
      }
    });
    await adminAudit(
      g.session,
      req,
      'billing.legacy_access.add',
      { type: 'billing_access_reviews', id: 'batch' },
      'success',
      {
        requested: ids.length,
        added,
      },
    );
    return back(reply, '/legacy-access', {
      ok: a('{n} contas adicionadas à revisão.', { n: added }),
    });
  });

  // ───────────────────────────── Eventos ─────────────────────────────
  app.get(`${BASE}/events`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const status = String((req.query as { status?: unknown }).status ?? '');
    const rows = await db.query<Record<string, string | number | null>>(
      `select id, stripe_event_id, type, status, attempts, last_error, received_at, processed_at
         from stripe_webhook_events where livemode = $1 and ($2 = '' or status = $2)
        order by id desc limit 200`,
      [livemode, status],
    );
    const reprocess = can(s.roles, 'events_reprocess');
    return render(
      reply,
      req,
      s,
      'system.events',
      a('Eventos da Stripe'),
      `${filterBar(
        field(
          'f-status',
          a('Status'),
          select(
            'f-status',
            'status',
            [
              ['', a('todos')],
              ...['received', 'processed', 'ignored', 'failed', 'dead'].map(
                (v): [string, string] => [v, statusText(v)],
              ),
            ],
            status,
          ),
        ),
      )}
${hudCard(
  a('Webhooks recebidos'),
  table(
    [
      a('Evento'),
      a('Tipo'),
      a('Status'),
      a('Tentativas'),
      a('Erro'),
      a('Recebido'),
      a('Processado'),
      '',
    ],
    rows.map((r) => [
      mono(String(r.stripe_event_id)),
      `<code class="mono-id">${e(String(r.type))}</code>`,
      statusPill(String(r.status)),
      e(String(r.attempts)),
      r.last_error ? `<span class="err-text">${e(String(r.last_error))}</span>` : '',
      `<span class="when">${e(dt(r.received_at as string))}</span>`,
      `<span class="when">${e(dt(r.processed_at as string | null))}</span>`,
      reprocess && (r.status === 'dead' || r.status === 'failed')
        ? quickPost(s, `${BASE}/events/${e(String(r.id))}/reprocess`, '', a('Reprocessar'))
        : '',
    ]),
  ),
  { icon: 'bolt', tag: 'FEED' },
)}`,
      a('Cada aviso da Stripe passa por aqui antes de mudar assinaturas e acessos.'),
    );
  });

  app.post(`${BASE}/events/:id/reprocess`, async (req, reply) => {
    const g = await guardPost(req, reply, 'events_reprocess');
    if (!g) return reply;
    const id = z.coerce
      .number()
      .int()
      .positive()
      .safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/events', { err: a('Evento inválido.') });
    const rows = await db.query(
      `update stripe_webhook_events set status = 'received', next_attempt_at = now(), attempts = 0
        where id = $1 and status in ('dead', 'failed') returning stripe_event_id`,
      [id.data],
    );
    await adminAudit(
      g.session,
      req,
      'billing.event.reprocess',
      { type: 'stripe_webhook_event', id: String(id.data) },
      rows.length ? 'success' : 'failure',
    );
    return back(
      reply,
      '/events',
      rows.length
        ? { ok: a('Evento recolocado na fila.') }
        : { err: a('Evento não está em falha.') },
    );
  });

  // ───────────────────────────── Reconciliação ─────────────────────────────
  app.get(`${BASE}/reconcile`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const runs = await db.query<Record<string, string | number | null>>(
      `select id, started_at, finished_at, status, checked, drift, details from billing_reconciliation_runs
        where livemode = $1 order by id desc limit 30`,
      [livemode],
    );
    return render(
      reply,
      req,
      s,
      'system.reconcile',
      a('Reconciliação com a Stripe'),
      `${
        can(s.roles, 'reconcile')
          ? `<div class="page-actions">${quickPost(s, `${BASE}/reconcile`, '', a('Reconciliar agora'), 'btn')}</div>`
          : ''
      }
${hudCard(
  a('Execuções'),
  table(
    [
      a('Execução'),
      a('Início'),
      a('Fim'),
      a('Status'),
      a('Verificadas'),
      a('Corrigidas'),
      a('Detalhes'),
    ],
    runs.map((r) => [
      `#${e(String(r.id))}`,
      `<span class="when">${e(dt(r.started_at as string))}</span>`,
      `<span class="when">${e(dt(r.finished_at as string | null))}</span>`,
      statusPill(String(r.status)),
      e(String(r.checked)),
      e(String(r.drift)),
      `<code class="mono-id clip">${e(JSON.stringify(r.details).slice(0, 300))}</code>`,
    ]),
    a('Nenhuma execução ainda.'),
  ),
  { icon: 'refresh', tag: 'SYNC' },
)}`,
      a(
        'Roda sozinha a cada 6 horas. Lê a Stripe e corrige o espelho local; nunca escreve na Stripe.',
      ),
    );
  });

  app.post(`${BASE}/reconcile`, async (req, reply) => {
    const g = await guardPost(req, reply, 'reconcile');
    if (!g) return reply;
    const stripe = stripeOr(reply, '/reconcile');
    if (!stripe) return reply;
    try {
      const r = await reconcileSubscriptions(db, stripe, { graceDays: opts.graceDays });
      await adminAudit(
        g.session,
        req,
        'billing.reconcile',
        { type: 'billing_reconciliation_run', id: String(r.runId) },
        'success',
        { checked: r.checked, drift: r.drift },
      );
      return back(reply, '/reconcile', {
        ok: a('Verificadas {checked}; corrigidas {drift}.', { checked: r.checked, drift: r.drift }),
      });
    } catch (err) {
      return back(reply, '/reconcile', {
        err: a('Falhou: {msg}', { msg: err instanceof Error ? err.message : 'erro' }),
      });
    }
  });

  // ───────────────────────────── Migração WordPress ─────────────────────────────
  app.get(`${BASE}/migration`, async (req, reply) => {
    const s = await guard(req, reply, 'migration');
    if (!s) return reply;
    const runs = await db.query<Record<string, unknown>>(
      `select id, mode, status, started_at, finished_at, summary from billing_migration_runs
        where livemode = $1 order by id desc limit 20`,
      [livemode],
    );
    const runId = Number((req.query as { run?: unknown }).run);
    const [detail] =
      Number.isInteger(runId) && runId > 0
        ? await db.query<{ rows: Record<string, unknown>[] }>(
            'select rows from billing_migration_runs where id = $1 and livemode = $2',
            [runId, livemode],
          )
        : [];
    const detailHtml = detail
      ? hudCard(
          a('Execução #{id}', { id: runId }),
          `<div class="page-actions"><a class="btn btn-ghost btn-sm" href="${BASE}/migration/${runId}.csv">${icon('download')}${e(a('Baixar CSV'))}</a></div>${table(
            [
              a('Assinatura'),
              a('E-mail'),
              a('Status'),
              a('Moeda'),
              a('Valor'),
              a('Ciclo'),
              a('Período até'),
              a('Ação'),
              a('Divergências'),
            ],
            detail.rows
              .slice(0, 500)
              .map((r) => [
                mono(String(r.subscription)),
                e(String(r.email ?? '—')),
                statusPill(String(r.status)),
                e(String(r.currency ?? '')),
                e(r.amount === null ? '—' : money(r.amount as number, r.currency as string)),
                e(String(r.interval ?? '')),
                `<span class="when">${e(dt(r.currentPeriodEnd as string | null))}</span>`,
                e(String(r.action)),
                e((r.issues as string[]).join(', ')),
              ]),
          )}`,
          { icon: 'layers' },
        )
      : '';
    const importAllowed = opts.legacyImportEnabled;
    return render(
      reply,
      req,
      s,
      'system.migration',
      a('Migração dos assinantes do WordPress'),
      `${alertBox('info', a('Lê assinaturas e clientes da Stripe (somente leitura). Não cria cobranças, não altera contratos e não cancela assinaturas. Rode a simulação, revise as divergências e só então importe.'))}
${hudCard(
  a('Rodar'),
  `<div class="page-actions">${quickPost(s, `${BASE}/migration/simulate`, '', a('Simular migração'), 'btn')}</div>
${
  importAllowed
    ? `<h3 class="sub-title">${e(a('Importar de verdade'))}</h3><form class="form-grid" method="post" action="${BASE}/migration/import" data-confirm="${e(a('Importar os assinantes do WordPress agora?'))}">${hidden(s)}
${field('m-confirm', a('Digite IMPORTAR para confirmar'), '<input id="m-confirm" name="confirm" required autocomplete="off">')}
<label class="check wide"><input type="checkbox" name="invites" value="yes"> ${e(a('Enviar convites (criação de senha) às contas novas'))}</label>
<div class="form-actions"><button class="btn btn-danger" type="submit">${e(a('Importar'))}</button></div></form>`
    : `<p class="hint">${e(a('Importação bloqueada neste ambiente (BILLING_LEGACY_IMPORT diferente de enabled). Em produção, só após o plano de transição aprovado.'))}</p>`
}`,
  { icon: 'download', tag: 'PLANT' },
)}
${hudCard(
  a('Execuções'),
  table(
    [a('Execução'), a('Modo'), a('Status'), a('Início'), a('Resumo'), ''],
    runs.map((r) => [
      `#${e(String(r.id))}`,
      e(statusText(String(r.mode))),
      statusPill(String(r.status)),
      `<span class="when">${e(dt(r.started_at as string))}</span>`,
      `<code class="mono-id clip">${e(JSON.stringify(r.summary).slice(0, 400))}</code>`,
      `<a class="btn btn-ghost btn-sm" href="${BASE}/migration?run=${e(String(r.id))}">${e(a('Ver'))}</a>`,
    ]),
    a('Nenhuma execução ainda.'),
  ),
  { icon: 'clock' },
)}
${detailHtml}`,
    );
  });

  app.get(`${BASE}/migration/:run.csv`, async (req, reply) => {
    const s = await guard(req, reply, 'migration');
    if (!s) return reply;
    const runId = Number((req.params as { run: string }).run);
    const [row] = await db.query<{ rows: Record<string, unknown>[] }>(
      'select rows from billing_migration_runs where id = $1 and livemode = $2',
      [Number.isInteger(runId) ? runId : 0, livemode],
    );
    if (!row) return reply.code(404).send({ error: 'not_found' });
    const csv = toCsv(
      [
        'subscription',
        'customer',
        'email',
        'status',
        'currency',
        'amount',
        'interval',
        'products',
        'current_period_end',
        'cancel_at_period_end',
        'action',
        'issues',
      ],
      row.rows.map((r) => [
        String(r.subscription),
        String(r.customer),
        (r.email as string | null) ?? null,
        String(r.status),
        (r.currency as string | null) ?? null,
        (r.amount as number | null) ?? null,
        (r.interval as string | null) ?? null,
        String(r.products),
        (r.currentPeriodEnd as string | null) ?? null,
        Boolean(r.cancelAtPeriodEnd),
        String(r.action),
        (r.issues as string[]).join('|'),
      ]),
    );
    await adminAudit(
      s,
      req,
      'billing.migration.export',
      { type: 'billing_migration_run', id: String(runId) },
      'success',
    );
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="migracao-${runId}.csv"`)
      .header('cache-control', 'no-store')
      .send(csv);
  });

  for (const mode of ['simulate', 'import'] as const) {
    app.post(`${BASE}/migration/${mode}`, async (req, reply) => {
      const g = await guardPost(req, reply, 'migration');
      if (!g) return reply;
      if (mode === 'import' && (!opts.legacyImportEnabled || g.body.confirm !== 'IMPORTAR'))
        return back(reply, '/migration', { err: a('Importação bloqueada ou não confirmada.') });
      const stripe = stripeOr(reply, '/migration');
      if (!stripe) return reply;
      try {
        const data = await fetchLegacyData(stripe);
        const r = await runMigration(db, {
          livemode,
          mode: mode === 'simulate' ? 'simulation' : 'import',
          actorUserId: g.session.user.id,
          subscriptions: data.subscriptions,
          customers: data.customers,
          disputes: data.disputes,
          graceDays: opts.graceDays,
          sendInvites: mode === 'import' && g.body.invites === 'yes',
          ctx: opts.ctx,
        });
        return reply.redirect(
          `${BASE}/migration?run=${r.runId}&ok=${encodeURIComponent(mode === 'simulate' ? a('Simulação: {total} assinaturas, {issues} com divergência.', { total: r.summary.total, issues: r.summary.issues }) : a('Importação: {total} assinaturas, {issues} com divergência.', { total: r.summary.total, issues: r.summary.issues }))}`,
          303,
        );
      } catch (err) {
        return back(reply, '/migration', {
          err: a('Falhou: {msg}', { msg: err instanceof Error ? err.message : 'erro' }),
        });
      }
    });
  }

  // ───────────────────────────── Relatórios (CSV) ─────────────────────────────
  app.get(`${BASE}/reports`, async (req, reply) => {
    const s = await guard(req, reply, 'finance');
    if (!s) return reply;
    const reports: [string, string, string][] = [
      [
        'subscriptions',
        a('Assinaturas'),
        a('Todas as assinaturas com estados Stripe, financeiro e acesso.'),
      ],
      ['invoices', a('Faturas'), a('Faturas com valores devidos e pagos, por moeda.')],
      ['refunds', a('Reembolsos'), a('Reembolsos registrados na Stripe.')],
      [
        'metrics',
        a('Métricas'),
        a('MRR, churn, receita e reembolsos dos últimos 30 dias por moeda.'),
      ],
    ];
    return render(
      reply,
      req,
      s,
      'billing.reports',
      a('Relatórios'),
      `<div class="report-grid">${reports
        .map(
          ([key, label, desc]) =>
            `<a class="report-card" href="${BASE}/reports/${key}.csv">${icon('download')}<strong>${e(label)}</strong><span>${e(desc)}</span><code>${key}.csv</code></a>`,
        )
        .join('')}</div>`,
      a(
        'Planilhas CSV por moeda, sem dados de cartão. Cada download fica no registro de auditoria.',
      ),
    );
  });

  app.get(`${BASE}/reports/:name.csv`, async (req, reply) => {
    const s = await guard(req, reply, 'finance');
    if (!s) return reply;
    const name = (req.params as { name: string }).name;
    let csv: string;
    if (name === 'subscriptions') {
      const rows = await db.query<Record<string, string | boolean | null>>(
        `select s.stripe_subscription_id, c.stripe_customer_id, s.stripe_status, s.financial_status, s.access_status,
                s.currency, s.current_period_end, s.cancel_at_period_end, s.dispute_hold, s.origin, s.created_at
           from billing_subscriptions s join billing_customers c on c.id = s.customer_id
          where s.livemode = $1 order by s.created_at`,
        [livemode],
      );
      csv = toCsv(
        [
          'subscription',
          'customer',
          'stripe_status',
          'financial_status',
          'access_status',
          'currency',
          'current_period_end',
          'cancel_at_period_end',
          'dispute_hold',
          'origin',
          'created_at',
        ],
        rows.map((r) =>
          [
            r.stripe_subscription_id,
            r.stripe_customer_id,
            r.stripe_status,
            r.financial_status,
            r.access_status,
            r.currency,
            r.current_period_end ? new Date(r.current_period_end as string).toISOString() : null,
            r.cancel_at_period_end,
            r.dispute_hold,
            r.origin,
            new Date(r.created_at as string).toISOString(),
          ].map((v) => (typeof v === 'boolean' ? v : (v ?? null))),
        ),
      );
    } else if (name === 'invoices') {
      const rows = await db.query<Record<string, string | null>>(
        `select stripe_invoice_id, stripe_subscription_id, status, currency, amount_due, amount_paid, billing_reason, created_at
           from billing_invoices where livemode = $1 order by created_at`,
        [livemode],
      );
      csv = toCsv(
        [
          'invoice',
          'subscription',
          'status',
          'currency',
          'amount_due',
          'amount_paid',
          'billing_reason',
          'created_at',
        ],
        rows.map((r) => [
          r.stripe_invoice_id,
          r.stripe_subscription_id,
          r.status,
          r.currency,
          r.amount_due,
          r.amount_paid,
          r.billing_reason,
          r.created_at ? new Date(r.created_at).toISOString() : null,
        ]),
      );
    } else if (name === 'refunds') {
      const rows = await db.query<Record<string, string | null>>(
        `select stripe_refund_id, stripe_charge_id, stripe_subscription_id, status, currency, amount, reason, created_at
           from billing_refunds where livemode = $1 order by created_at`,
        [livemode],
      );
      csv = toCsv(
        [
          'refund',
          'charge',
          'subscription',
          'status',
          'currency',
          'amount',
          'reason',
          'created_at',
        ],
        rows.map((r) => [
          r.stripe_refund_id,
          r.stripe_charge_id,
          r.stripe_subscription_id,
          r.status,
          r.currency,
          r.amount,
          r.reason,
          r.created_at ? new Date(r.created_at).toISOString() : null,
        ]),
      );
    } else if (name === 'metrics') {
      const m = await billingMetrics(db, livemode);
      csv = toCsv(
        [
          'currency',
          'active',
          'grace',
          'suspended',
          'mrr_minor',
          'new_30d',
          'ended_30d',
          'churn_30d',
          'revenue_30d_minor',
          'refunds_30d_minor',
        ],
        m.byCurrency.map((c) => [
          c.currency,
          c.activeSubscriptions,
          c.graceSubscriptions,
          c.suspendedSubscriptions,
          c.mrr,
          c.new30d,
          c.ended30d,
          c.churn30d.toFixed(4),
          c.revenue30d,
          c.refunds30d,
        ]),
      );
    } else return reply.code(404).send({ error: 'not_found' });
    await adminAudit(s, req, 'billing.report.export', { type: 'report', id: name }, 'success');
    return reply
      .type('text/csv; charset=utf-8')
      .header(
        'content-disposition',
        `attachment; filename="${name}-${livemode ? 'live' : 'test'}.csv"`,
      )
      .header('cache-control', 'no-store')
      .send(csv);
  });

  // ───────────────────────────── Configurações ─────────────────────────────
  app.get(`${BASE}/settings`, async (req, reply) => {
    const s = await guard(req, reply, 'settings');
    if (!s) return reply;
    const rows = await db.query<{ key: string; value: unknown }>(
      'select key, value from billing_settings',
    );
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    const mode = await getPaymentMode(db, { fresh: true });
    const history = await db.query<{
      previous_mode: string;
      new_mode: string;
      reason: string;
      result: string;
      created_at: string;
      actor: string | null;
    }>(
      `select h.previous_mode, h.new_mode, h.reason, h.result, h.created_at,
              (select email from user_emails where user_id = h.actor_user_id and is_primary) as actor
         from billing_payment_mode_history h order by h.id desc limit 20`,
    );
    const delivery = await db.query<{ app_key: string; status: string; last_error: string | null }>(
      `select distinct on (app_key) app_key, status, last_error from product_events
        where type = 'commercial.mode' order by app_key, id desc`,
    );
    const modeLabel = (m: string) =>
      m === 'paid' ? a('LIGADO (modo pago)') : a('DESLIGADO (modo gratuito)');
    const days = Number(get('trial_days') ?? 0);
    // Chave do teste grátis: só existe com o pagamento ligado.
    const trialSwitch =
      mode !== 'paid'
        ? ''
        : `<div class="sub-switch" data-trial-switch="${days > 0 ? 'on' : 'off'}"><h3>${e(a('7 dias grátis — Liga/Desliga'))}</h3>
<p>${e(a('Agora está:'))} ${pill(days > 0 ? a('LIGADO ({days} dias grátis)', { days }) : a('DESLIGADO (pagamento direto)'), days > 0 ? 'ok' : 'warn')}</p>
<p class="hint">${e(
            days > 0
              ? a(
                  'A tela de inscrição e as páginas de vendas do gamepro.gg mostram o teste grátis. O cartão é cadastrado e a cobrança só sai no fim do teste.',
                )
              : a(
                  'A tela de inscrição e as páginas de vendas do gamepro.gg mostram o pagamento normal, cobrado na hora.',
                ),
          )} ${e(a('Quem já está em teste não muda.'))}</p>
${formGrid(
  s,
  `${BASE}/settings/trial`,
  days > 0
    ? '<input type="hidden" name="trial" value="off">'
    : `<input type="hidden" name="trial" value="on">${field('s-trial', a('Dias de teste grátis'), '<input id="s-trial" name="trial_days" type="number" min="1" max="90" required value="7">')}`,
  days > 0 ? a('Desligar os dias grátis') : a('Ligar os dias grátis'),
)}</div>`;
    const paymentCard = hudCard(
      a('Pagamento Global — Liga/Desliga'),
      `<p data-payment-mode="${e(mode)}">${e(a('Agora está:'))} ${pill(modeLabel(mode), mode === 'paid' ? 'ok' : 'warn')}</p>
<p class="hint">${e(
        mode === 'paid'
          ? a(
              'Checkout Stripe é a porta de entrada; cadastro público direto (formulário e FACEIT) fechado; login, recuperação e contas existentes seguem normais.',
            )
          : a(
              'Sem checkout; cadastro público aberto; todas as plataformas liberam acesso pelo modo global gratuito, sem assinatura fictícia.',
            ),
      )}</p>
${formGrid(
  s,
  `${BASE}/settings/payment-mode`,
  `<input type="hidden" name="mode" value="${mode === 'paid' ? 'free' : 'paid'}">${field('pm-reason', a('Justificativa'), '<input id="pm-reason" name="reason" required minlength="10" maxlength="500">', 'wide')}
<label class="check wide"><input type="checkbox" name="confirm" value="yes" required> <span>${e(a('Confirmo a troca do modo comercial de todas as plataformas GamePro.'))}</span></label>`,
  mode === 'paid'
    ? a('Desligar pagamento (ir para o modo gratuito)')
    : a('Ligar pagamento (ir para o modo pago)'),
)}
${trialSwitch}
${table(
  [a('Plataforma'), a('Último aviso'), a('Erro')],
  delivery.map((d) => [e(d.app_key), statusPill(d.status), e(d.last_error ?? '—')]),
  a('Nenhum aviso enviado ainda.'),
)}
${quickPost(s, `${BASE}/settings/payment-mode/resend`, '', a('Reenviar estado às plataformas'), 'btn btn-sm')}
${table(
  [a('Quando'), a('Antes'), a('Depois'), a('Resultado'), a('Administrador'), a('Justificativa')],
  history.map((h) => [
    `<span class="when">${e(dt(h.created_at))}</span>`,
    e(h.previous_mode),
    e(h.new_mode),
    e(h.result),
    e(h.actor ?? a('sistema')),
    e(h.reason),
  ]),
  a('Nenhuma troca registrada.'),
)}`,
      { icon: 'bolt', tag: 'GLOBAL' },
    );
    return render(
      reply,
      req,
      s,
      'billing.settings',
      a('Configurações de venda'),
      `${paymentCard}
${hudCard(
  a('Checkout do GamePro ID'),
  formGrid(
    s,
    `${BASE}/settings`,
    `${field(
      's-open',
      a('Checkout aberto'),
      select(
        's-open',
        'checkout_open',
        [
          ['true', a('sim')],
          ['false', a('não')],
        ],
        get('checkout_open') === true ? 'true' : 'false',
      ),
    )}`,
    a('Salvar'),
  ),
  { icon: 'sliders', tag: 'CONFIG' },
)}
<p class="hint">${e(a('Carência por inadimplência: {days} dias (variável BILLING_GRACE_DAYS, decisão do dono).', { days: opts.graceDays }))}</p>`,
      a('Só preços marcados como à venda em Planos e acessos aparecem no checkout.'),
    );
  });

  app.post(`${BASE}/settings`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const open = g.body.checkout_open === 'true';
    await db.query(
      `update billing_settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1`,
      ['checkout_open', JSON.stringify(open), g.session.user.id],
    );
    await adminAudit(
      g.session,
      req,
      'billing.settings',
      { type: 'billing_settings', id: 'commercial' },
      'success',
      { checkout_open: open },
    );
    return back(reply, '/settings', { ok: a('Configurações salvas.') });
  });

  /** Chave dos dias grátis, dentro do Pagamento Global. Vale para novas assinaturas; não mexe nas que existem. */
  app.post(`${BASE}/settings/trial`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const on = z.enum(['on', 'off']).safeParse(g.body.trial);
    const input = z.coerce.number().int().min(1).max(90).safeParse(g.body.trial_days);
    if (!on.success || (on.data === 'on' && !input.success))
      return back(reply, '/settings', { err: a('Escolha entre 1 e 90 dias grátis.') });
    if ((await getPaymentMode(db, { fresh: true })) !== 'paid')
      return back(reply, '/settings', {
        err: a('Ligue o pagamento antes de ligar os dias grátis.'),
      });
    const days = on.data === 'on' && input.success ? input.data : 0;
    await db.query(
      `update billing_settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1`,
      ['trial_days', JSON.stringify(days), g.session.user.id],
    );
    await adminAudit(
      g.session,
      req,
      'billing.trial',
      { type: 'billing_settings', id: 'trial_days' },
      'success',
      { trial_days: days },
    );
    return back(reply, '/settings', {
      ok: days
        ? a('Dias grátis ligados. As páginas de vendas mudam em até 1 minuto.')
        : a('Dias grátis desligados. As páginas de vendas mudam em até 1 minuto.'),
    });
  });

  app.post(`${BASE}/settings/payment-mode`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const mode = z.enum(['free', 'paid']).safeParse(g.body.mode);
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!mode.success || !reason.success || g.body.confirm !== 'yes')
      return back(reply, '/settings', {
        err: a('Escolha o estado, escreva a justificativa e confirme a troca.'),
      });
    const r = await setPaymentMode(db, {
      mode: mode.data,
      actor: g.session.user.id,
      reason: reason.data,
    });
    await adminAudit(
      g.session,
      req,
      'billing.payment_mode',
      { type: 'billing_settings', id: 'payment_mode' },
      r.ok ? 'success' : 'failure',
      {
        previous: r.previous,
        mode: r.mode,
        changed: r.changed,
        version: r.version,
        notified: r.notified,
        reason: reason.data,
      },
    );
    return back(
      reply,
      '/settings',
      r.changed
        ? { ok: a('Modo comercial trocado; {n} plataformas avisadas.', { n: r.notified }) }
        : { ok: a('Nada mudou: o modo já era esse.') },
    );
  });

  app.post(`${BASE}/settings/payment-mode/resend`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const current = await getPaymentMode(db, { fresh: true });
    const r = await setPaymentMode(db, {
      mode: current,
      actor: g.session.user.id,
      reason: 'reenvio do estado atual às plataformas',
      resend: true,
    });
    await adminAudit(
      g.session,
      req,
      'billing.payment_mode.resend',
      { type: 'billing_settings', id: 'payment_mode' },
      'success',
      {
        mode: current,
        notified: r.notified,
      },
    );
    return back(reply, '/settings', {
      ok: a('Modo comercial trocado; {n} plataformas avisadas.', { n: r.notified }),
    });
  });

  // Segurança da conta fica em /account/security (o menu da equipe não repete a página).
  app.get(`${BASE}/security`, async (_req, reply) => reply.redirect('/account/security', 303));

  // ───────────────────────────── Registro de auditoria ─────────────────────────────
  app.get(`${BASE}/audit`, async (req, reply) => {
    const s = await guard(req, reply, 'audit');
    if (!s) return reply;
    const q = req.query as { action?: unknown; outcome?: unknown; page?: unknown };
    const action = String(q.action ?? '')
      .trim()
      .slice(0, 80);
    const outcome = ['success', 'failure', 'denied'].includes(String(q.outcome))
      ? String(q.outcome)
      : '';
    const pageNo = Math.max(1, Math.min(1000, Number(q.page) || 1));
    const size = 100;
    const rows = await db.query<{
      occurred_at: string;
      action: string;
      outcome: string;
      actor_type: string;
      actor: string | null;
      target_type: string | null;
      target_id: string | null;
      ip: string | null;
      metadata: unknown;
    }>(
      `select a.occurred_at, a.action, a.outcome, a.actor_type, a.target_type, a.target_id, host(a.ip) as ip, a.metadata,
              (select email from user_emails where user_id = a.actor_user_id and is_primary) as actor
         from audit_logs a
        where ($1 = '' or a.action like $1 || '%') and ($2 = '' or a.outcome = $2)
        order by a.occurred_at desc limit ${size + 1} offset ${(pageNo - 1) * size}`,
      [action.replace(/[%_\\]/g, (c) => `\\${c}`), outcome],
    );
    await adminAudit(
      s,
      req,
      'admin.audit.view',
      { type: 'audit_logs', id: action || '*' },
      'success',
    );
    const more = rows.length > size;
    const qs = (p: number) => new URLSearchParams({ action, outcome, page: String(p) }).toString();
    const outcomePill = (o: string) =>
      o === 'success'
        ? pill(a('sucesso'), 'ok')
        : o === 'denied'
          ? pill(a('negado'), 'danger')
          : pill(a('falha'), 'warn');
    return render(
      reply,
      req,
      s,
      'system.audit',
      a('Registro de auditoria'),
      `${filterBar(
        `${field('f-action', a('Ação começa com'), `<input id="f-action" name="action" value="${e(action)}" placeholder="auth. / admin. / billing." autocomplete="off">`, 'grow')}
${field(
  'f-outcome',
  a('Resultado'),
  select(
    'f-outcome',
    'outcome',
    [
      ['', a('todos')],
      ['success', a('sucesso')],
      ['failure', a('falha')],
      ['denied', a('negado')],
    ],
    outcome,
  ),
)}`,
      )}
${hudCard(
  a('Eventos'),
  table(
    [a('Quando'), a('Ação'), a('Resultado'), a('Quem'), a('Alvo'), a('IP'), a('Detalhes')],
    rows
      .slice(0, size)
      .map((r) => [
        `<span class="when">${e(dt(r.occurred_at))}</span>`,
        `<code class="mono-id">${e(r.action)}</code>`,
        outcomePill(r.outcome),
        r.actor ? e(r.actor) : `<span class="hint">${e(r.actor_type)}</span>`,
        r.target_id
          ? `<span class="hint">${e(r.target_type ?? '')}</span><br><code class="mono-id clip">${e(r.target_id)}</code>`
          : '',
        r.ip ? `<span class="ip">${e(r.ip)}</span>` : '',
        `<code class="mono-id clip">${e(JSON.stringify(r.metadata ?? {}).slice(0, 240))}</code>`,
      ]),
  ),
  { icon: 'clock', tag: 'DEMO' },
)}
<nav class="pager" aria-label="${e(a('Páginas'))}"><span>${e(a('Página {n}', { n: pageNo }))}</span><span>${pageNo > 1 ? `<a href="${BASE}/audit?${qs(pageNo - 1)}">${e(a('← Anterior'))}</a>` : ''} ${more ? `<a href="${BASE}/audit?${qs(pageNo + 1)}">${e(a('Próxima →'))}</a>` : ''}</span></nav>`,
      a(
        'Tudo o que acontece no GamePro ID: logins, ações da equipe, cobrança. Somente leitura; nada aqui é apagado.',
      ),
    );
  });

  // ───────────────────────────── Funções da equipe ─────────────────────────────
  app.get(`${BASE}/roles`, async (req, reply) => {
    const s = await guard(req, reply, 'roles');
    if (!s) return reply;
    const rows = await db.query<Record<string, string | null>>(
      `select a.role, a.granted_at, (select email from user_emails where user_id = a.user_id and is_primary) as email,
              u.mfa_email_enabled::text as mfa
         from admin_role_assignments a join users u on u.id = a.user_id
        where a.revoked_at is null order by email, role`,
    );
    return render(
      reply,
      req,
      s,
      'system.roles',
      a('Funções da equipe'),
      `${hudCard(
        a('Quem tem acesso'),
        table(
          [a('Membro da equipe'), a('Função'), a('Verificação em duas etapas'), a('Desde'), ''],
          rows.map((r) => {
            const info = roleInfo(r.role as AdminRole);
            return [
              e(r.email ?? ''),
              `<strong>${e(info.label)}</strong><br><code class="mono-id">${e(r.role ?? '')}</code>`,
              r.mfa === 'true' ? pill(a('ligada'), 'ok') : pill(a('desligada'), 'warn'),
              `<span class="when">${e(dt(r.granted_at))}</span>`,
              PERMANENT_ROLES.includes(r.role as AdminRole)
                ? `<span class="badge badge-info" title="${e(a('Função permanente: ninguém pode removê-la, nem a própria pessoa.'))}">${icon('lock')}${e(a('Protegida'))}</span>`
                : quickPost(
                    s,
                    `${BASE}/roles/revoke`,
                    `<input type="hidden" name="email" value="${e(r.email ?? '')}"><input type="hidden" name="role" value="${e(r.role ?? '')}">`,
                    a('Remover'),
                    'btn btn-ghost btn-sm',
                    a('Remover a função {role} de {email}?', {
                      role: info.label,
                      email: r.email ?? '',
                    }),
                  ),
            ];
          }),
        ),
        { icon: 'crown', tag: 'SQUAD' },
      )}
${hudCard(
  a('Dar uma função'),
  formGrid(
    s,
    `${BASE}/roles/grant`,
    `${field('r-email', a('E-mail do GamePro ID'), '<input id="r-email" name="email" type="email" required>')}
${field(
  'r-role',
  a('Função'),
  select(
    'r-role',
    'role',
    ADMIN_ROLES.map((r): [string, string] => [r, roleInfo(r).label]),
    'user_support',
  ),
)}`,
    a('Dar função'),
  ),
  { icon: 'userPlus', tag: 'NEW' },
)}
${hudCard(
  a('O que cada função pode fazer'),
  `<dl class="role-list">${ADMIN_ROLES.map((r) => {
    const info = roleInfo(r);
    return `<div><dt>${e(info.label)} <code class="mono-id">${r}</code></dt><dd>${e(info.desc)}</dd></div>`;
  }).join('')}</dl>`,
  { icon: 'info', tag: 'INTEL' },
)}`,
      a(
        'Só quem tem uma função aqui vê o menu da equipe. Toda mudança fica no registro de auditoria.',
      ),
    );
  });

  for (const op of ['grant', 'revoke'] as const) {
    app.post(`${BASE}/roles/${op}`, async (req, reply) => {
      const g = await guardPost(req, reply, 'roles');
      if (!g) return reply;
      const parsed = z.object({ email: z.email(), role: z.enum(ADMIN_ROLES) }).safeParse(g.body);
      if (!parsed.success) return back(reply, '/roles', { err: a('Dados inválidos.') });
      const userId = await userByEmail(parsed.data.email);
      if (!userId) return back(reply, '/roles', { err: a('Nenhum GamePro ID com esse e-mail.') });
      if (op === 'revoke' && PERMANENT_ROLES.includes(parsed.data.role)) {
        await adminAudit(
          g.session,
          req,
          'admin.role.revoke',
          { type: 'user', id: userId },
          'denied',
          { role: parsed.data.role, reason: 'permanent_role' },
        );
        return back(reply, '/roles', {
          err: a(
            'A função Super administrador é permanente: ninguém pode removê-la, nem a própria pessoa.',
          ),
        });
      }
      const changed =
        op === 'grant'
          ? await grantRole(db, userId, parsed.data.role, g.session.user.id)
          : await revokeRole(db, userId, parsed.data.role, g.session.user.id);
      await adminAudit(
        g.session,
        req,
        `admin.role.${op}`,
        { type: 'user', id: userId },
        changed ? 'success' : 'failure',
        { role: parsed.data.role },
      );
      return back(
        reply,
        '/roles',
        changed ? { ok: a('Função atualizada.') } : { err: a('Nada mudou.') },
      );
    });
  }
}
