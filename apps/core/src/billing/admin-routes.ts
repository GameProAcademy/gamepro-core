import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { normalizeEmail, type UserRecord } from '../identity/users.js';
import { adminPage, alertBox, escapeHtml } from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { formatMoney } from '../mail/billing-templates.js';
import { sessionUser } from './account-routes.js';
import { syncCatalog } from './catalog.js';
import type { BillingRuntime } from './checkout.js';
import { syncSubscriptionGrants } from './entitlements.js';
import { billingMetrics, toCsv } from './metrics.js';
import { fetchLegacyData, runMigration } from './migration.js';
import type { BillingContext } from './notify.js';
import { applySubscription } from './processor.js';
import {
  ADMIN_ROLES,
  can,
  grantRole,
  revokeRole,
  rolesOf,
  type AdminRole,
  type Permission,
} from './rbac.js';
import { reconcileSubscriptions } from './reconcile.js';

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
const NAV: { key: string; path: string; label: string; perm: Permission }[] = [
  { key: 'dashboard', path: '', label: 'Painel', perm: 'view' },
  { key: 'customers', path: '/customers', label: 'Clientes', perm: 'view' },
  { key: 'subscriptions', path: '/subscriptions', label: 'Assinaturas', perm: 'view' },
  { key: 'catalog', path: '/catalog', label: 'Catálogo e acessos', perm: 'view' },
  { key: 'coupons', path: '/coupons', label: 'Cupons', perm: 'view' },
  { key: 'finance', path: '/finance', label: 'Financeiro', perm: 'finance' },
  { key: 'disputes', path: '/disputes', label: 'Disputas', perm: 'view' },
  { key: 'entitlements', path: '/entitlements', label: 'Entitlements', perm: 'view' },
  { key: 'events', path: '/events', label: 'Eventos Stripe', perm: 'view' },
  { key: 'reconcile', path: '/reconcile', label: 'Reconciliação', perm: 'view' },
  { key: 'migration', path: '/migration', label: 'Migração WordPress', perm: 'migration' },
  { key: 'reports', path: '/reports', label: 'Relatórios', perm: 'finance' },
  { key: 'settings', path: '/settings', label: 'Configurações', perm: 'settings' },
  { key: 'roles', path: '/roles', label: 'Papéis', perm: 'roles' },
  { key: 'security', path: '/security', label: 'Minha segurança', perm: 'view' },
];

const e = escapeHtml;
const dt = (v: string | null | undefined) =>
  v ? new Date(v).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';
const money = (v: string | number | null | undefined, cur: string | null | undefined) =>
  v === null || v === undefined || !cur ? '—' : formatMoney(Number(v), cur, 'pt-BR');

function table(head: string[], rows: string[][]): string {
  if (!rows.length) return '<p class="hint">Nada encontrado.</p>';
  return `<div class="table-wrap"><table class="data"><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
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
        adminPage({
          title: 'Acesso negado',
          active: '',
          nav: [],
          user: '',
          content: `<h1>Acesso negado</h1>${alertBox('error', msg)}<a class="btn" href="/account/login">Entrar</a>`,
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
    if (!roles.length) return fail(403, 'Sua conta não tem papel administrativo.', 'no_role');
    // MFA do admin é opcional (decisão do dono, 15/12/2026). Quem ativou precisa ter entrado com o código:
    // uma sessão aberta antes de ativar a MFA não vale para o Admin.
    if (s.user.mfa_email_enabled && !s.amr.includes('otp')) {
      return fail(
        403,
        'Sua conta tem verificação em duas etapas ativa: saia e entre de novo usando o código enviado por e-mail.',
        'mfa_session_required',
      );
    }
    if (Date.now() / 1000 - s.loginTs > maxAge) {
      return fail(401, 'Sessão administrativa expirada. Saia e entre de novo.', 'stale_login');
    }
    if (!can(roles, perm)) return fail(403, 'Seu papel não permite esta ação.', 'permission');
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
  const back = (reply: FastifyReply, path: string, msg: { ok?: string; err?: string }) =>
    reply.redirect(
      `${BASE}${path}?${new URLSearchParams(msg.ok ? { ok: msg.ok } : { err: msg.err ?? 'erro' })}`,
      303,
    );

  function render(
    reply: FastifyReply,
    req: FastifyRequest,
    s: AdminSession,
    active: string,
    title: string,
    content: string,
  ) {
    const q = req.query as { ok?: unknown; err?: unknown };
    const flash =
      typeof q.ok === 'string'
        ? alertBox('success', q.ok.slice(0, 200))
        : typeof q.err === 'string'
          ? alertBox('error', q.err.slice(0, 200))
          : '';
    const mode = livemode
      ? '<span class="badge badge-warn">LIVE</span>'
      : '<span class="badge badge-ok">TESTE</span>';
    return reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        adminPage({
          title: `${title} · Admin`,
          active,
          user: `${s.user.email} · ${s.roles.join(', ')}`,
          nav: NAV.filter((n) => can(s.roles, n.perm)).map((n) => ({
            key: n.key,
            href: `${BASE}${n.path}`,
            label: n.label,
          })),
          content: `<div class="panel-head"><span class="eyebrow">Subscriptions & Billing ${mode}</span><h1>${e(title)}</h1></div>${flash}${content}`,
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
      void back(reply, path, { err: 'Stripe não configurada neste ambiente (STRIPE_SECRET_KEY).' });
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
          'error',
          'Verificação em duas etapas desligada na sua conta. Recomendado para o Admin: ative em Minha segurança.',
        );
    const cards = `${mfaHint}<div class="metrics">
<div class="metric"><div class="k">Disputas abertas</div><div class="v">${m.openDisputes}</div></div>
<div class="metric"><div class="k">Eventos em dead-letter</div><div class="v">${m.deadEvents}</div></div>
<div class="metric"><div class="k">Vínculos pendentes</div><div class="v">${m.pendingLinks}</div></div>
<div class="metric"><div class="k">Última reconciliação</div><div class="v">${m.lastReconciliation ? `${e(m.lastReconciliation.status)} · ${m.lastReconciliation.drift}` : '—'}</div></div>
</div>`;
    const rows = m.byCurrency.map((c) => [
      e(c.currency.toUpperCase()),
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
      'dashboard',
      'Painel',
      `${cards}<h2>Métricas por moeda (nunca somadas entre moedas)</h2>${table(
        [
          'Moeda',
          'Ativas',
          'Carência',
          'Suspensas',
          'MRR',
          'Novas 30d',
          'Encerradas 30d',
          'Churn 30d',
          'Receita 30d',
          'Reembolsos 30d',
        ],
        rows,
      )}`,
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
      `<span class="mono">${e(r.stripe_customer_id)}</span>`,
      e(r.email_normalized ?? '—'),
      `<span class="badge ${r.link_status === 'linked' ? 'badge-ok' : 'badge-warn'}">${e(r.link_status)}</span>`,
      e(r.user_email ?? '—'),
      e(r.subs),
      canLink
        ? `<form class="inline-form" method="post" action="${BASE}/customers/${e(r.id)}/link">${hidden(s)}
<label>E-mail do GamePro ID<input name="email" type="email" required maxlength="254"></label>
<label>Justificativa<input name="reason" required minlength="10" maxlength="300"></label>
<button class="btn" type="submit">Vincular</button></form>${
            r.link_status === 'linked'
              ? `<form class="inline-form" method="post" action="${BASE}/customers/${e(r.id)}/unlink">${hidden(s)}<label>Justificativa<input name="reason" required minlength="10" maxlength="300"></label><button class="btn btn-ghost" type="submit">Desvincular</button></form>`
              : ''
          }`
        : '',
    ]);
    return render(
      reply,
      req,
      s,
      'customers',
      'Clientes',
      `<form class="inline-form" method="get"><label>Busca (e-mail ou cus_)<input name="q" value="${e(q)}"></label>
<label>Vínculo<select name="status"><option value="">todos</option>${['linked', 'pending', 'conflict', 'unlinked'].map((v) => `<option${v === status ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
<button class="btn btn-ghost" type="submit">Filtrar</button></form>
${table(['Cliente Stripe', 'E-mail na Stripe', 'Vínculo', 'GamePro ID', 'Assinaturas', 'Ações'], body)}`,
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
      return back(reply, '/customers', { err: 'Dados inválidos.' });
    const userId = await userByEmail(email.data);
    if (!userId) return back(reply, '/customers', { err: 'Nenhum GamePro ID com esse e-mail.' });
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
      done ? { ok: 'Cliente vinculado.' } : { err: 'Cliente não encontrado.' },
    );
  });

  app.post(`${BASE}/customers/:id/unlink`, async (req, reply) => {
    const g = await guardPost(req, reply, 'customer_link');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!id.success || !reason.success)
      return back(reply, '/customers', { err: 'Dados inválidos.' });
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
    return back(reply, '/customers', { ok: 'Cliente desvinculado; direitos revogados.' });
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
      `<a class="mono" href="${BASE}/subscriptions/${e(r.stripe_subscription_id)}">${e(r.stripe_subscription_id)}</a>`,
      e(r.email ?? '—'),
      e(r.stripe_status),
      e(r.financial_status),
      `<span class="badge ${r.access_status === 'active' && !r.dispute_hold ? 'badge-ok' : 'badge-warn'}">${e(r.dispute_hold ? 'disputa' : r.access_status)}</span>`,
      e(r.currency?.toUpperCase() ?? '—'),
      e(dt(r.current_period_end)) + (r.cancel_at_period_end ? ' (cancela)' : ''),
      e(r.origin),
    ]);
    return render(
      reply,
      req,
      s,
      'subscriptions',
      'Assinaturas',
      `<form class="inline-form" method="get"><label>Acesso<select name="access"><option value="">todos</option>${['active', 'grace', 'suspended', 'ended', 'none'].map((v) => `<option${v === status ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
<label>Origem<select name="origin"><option value="">todas</option>${['core', 'stripe', 'legacy_wordpress'].map((v) => `<option${v === origin ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
<button class="btn btn-ghost" type="submit">Filtrar</button></form>
${table(['Assinatura', 'Cliente', 'Stripe', 'Financeiro', 'Acesso', 'Moeda', 'Período até', 'Origem'], body)}`,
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
    const actions = manage
      ? `<section class="card-block"><h2>Ações (executadas na Stripe; o estado local muda pelo webhook)</h2>
${['cancel_at_period_end', 'resume', 'cancel_now']
  .map(
    (
      a,
    ) => `<form class="inline-form" method="post" action="${BASE}/subscriptions/${e(id.data)}/${a}">${hidden(s)}
<label>Justificativa<input name="reason" required minlength="10" maxlength="300"></label>
<button class="btn${a === 'cancel_now' ? ' btn-danger' : ' btn-ghost'}" type="submit">${a === 'cancel_at_period_end' ? 'Cancelar no fim do período' : a === 'resume' ? 'Desfazer cancelamento' : 'Cancelar agora'}</button></form>`,
  )
  .join('')}</section>`
      : '';
    return render(
      reply,
      req,
      s,
      'subscriptions',
      `Assinatura ${id.data}`,
      `<dl class="kv">
<dt>Cliente</dt><dd class="mono">${e(String(sub.stripe_customer_id))} · ${e(String(sub.link_status))} · ${e(String(sub.user_email ?? '—'))}</dd>
<dt>Stripe / financeiro / acesso</dt><dd>${e(String(sub.stripe_status))} / ${e(String(sub.financial_status))} / ${e(String(sub.access_status))}${sub.dispute_hold ? ' · <span class="badge badge-warn">retida por disputa</span>' : ''}</dd>
<dt>Período até</dt><dd>${e(dt(sub.current_period_end as string | null))}${sub.cancel_at_period_end ? ' (cancelamento agendado)' : ''}</dd>
<dt>Carência até</dt><dd>${e(dt(sub.grace_until as string | null))}</dd>
<dt>Origem</dt><dd>${e(String(sub.origin))}${sub.imported_at ? ` · importada ${e(dt(sub.imported_at as string))}` : ''}</dd>
</dl>
${actions}
<h2>Itens</h2>${table(
        ['Preço', 'Produto', 'Qtd.'],
        items.map((i) => [
          `<span class="mono">${e(i.stripe_price_id)}</span>`,
          `<span class="mono">${e(i.stripe_product_id)}</span>`,
          String(i.quantity),
        ]),
      )}
<h2>Direitos</h2>${table(
        ['App', 'Direito', 'Status', 'Até'],
        grants.map((g) => [
          e(g.app_key ?? ''),
          e(g.entitlement_key ?? ''),
          e(g.status ?? ''),
          e(dt(g.ends_at)),
        ]),
      )}
<h2>Faturas</h2>${table(
        ['Fatura', 'Status', 'Devido', 'Pago', 'Data'],
        invoices.map((i) => [
          `<span class="mono">${e(i.stripe_invoice_id ?? '')}</span>`,
          e(i.status ?? ''),
          e(money(i.amount_due, i.currency)),
          e(money(i.amount_paid, i.currency)),
          e(dt(i.created_at)),
        ]),
      )}
<h2>Histórico</h2>${table(
        ['Quando', 'Stripe', 'Acesso', 'Evento'],
        hist.map((h) => [
          e(dt(h.occurred_at)),
          e(`${h.from_stripe_status ?? '∅'} → ${h.to_stripe_status ?? ''}`),
          e(`${h.from_access_status ?? '∅'} → ${h.to_access_status ?? ''}`),
          `<span class="mono">${e(h.stripe_event_id ?? '')}</span>`,
        ]),
      )}`,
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
        return back(reply, path, { err: 'Justificativa obrigatória (10+ caracteres).' });
      const stripe = stripeOr(reply, path);
      if (!stripe) return reply;
      const [owned] = await db.query(
        'select 1 from billing_subscriptions where stripe_subscription_id = $1 and livemode = $2',
        [id.data, livemode],
      );
      if (!owned) return back(reply, '/subscriptions', { err: 'Assinatura não encontrada.' });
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
        return back(reply, path, { ok: 'Feito na Stripe.' });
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
          err: `Stripe recusou: ${err instanceof Error ? err.message : 'erro'}`,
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
        where livemode = $1 order by stripe_product_id, app_key`,
      [livemode],
    );
    const cat = can(s.roles, 'catalog');
    return render(
      reply,
      req,
      s,
      'catalog',
      'Catálogo e acessos',
      `${cat ? `<form class="inline-form" method="post" action="${BASE}/catalog/sync">${hidden(s)}<button class="btn" type="submit">Sincronizar com a Stripe</button></form>` : ''}
<h2>Preços (${livemode ? 'Live' : 'Teste'})</h2>
${table(
  ['Preço', 'Produto', 'Moeda', 'Valor', 'Ciclo', 'Ativo na Stripe', 'À venda'],
  prices.map((p) => [
    `<span class="mono">${e(p.stripe_price_id)}</span>`,
    e(p.name),
    e(p.currency.toUpperCase()),
    e(money(p.unit_amount, p.currency)),
    e(p.recurring_interval ?? 'avulso'),
    p.active ? 'sim' : 'não',
    cat && p.active && p.recurring_interval
      ? `<form class="inline-form" method="post" action="${BASE}/catalog/prices/${e(p.stripe_price_id)}">${hidden(s)}<input type="hidden" name="enabled" value="${p.checkout_enabled ? 'false' : 'true'}"><button class="btn${p.checkout_enabled ? '' : ' btn-ghost'}" type="submit">${p.checkout_enabled ? 'Sim — retirar' : 'Não — vender'}</button></form>`
      : p.checkout_enabled
        ? 'sim'
        : 'não',
  ]),
)}
<h2>Políticas de acesso (produto → app)</h2>
${table(
  ['Produto', 'App', 'Direito', 'Ativa', ''],
  policies.map((p) => [
    `<span class="mono">${e(p.stripe_product_id)}</span>`,
    e(p.app_key),
    e(p.entitlement_key),
    p.active ? 'sim' : 'não',
    cat
      ? `<form class="inline-form" method="post" action="${BASE}/catalog/policies/${e(p.id)}">${hidden(s)}<input type="hidden" name="active" value="${p.active ? 'false' : 'true'}"><button class="btn btn-ghost" type="submit">${p.active ? 'Desativar' : 'Ativar'}</button></form>`
      : '',
  ]),
)}
${
  cat
    ? `<form class="inline-form" method="post" action="${BASE}/catalog/policies">${hidden(s)}
<label>Produto (prod_…)<input name="product" required pattern="prod_[A-Za-z0-9]+"></label>
<label>App<select name="app"><option>cs2pro</option><option>academy</option><option>community</option></select></label>
<label>Direito<input name="entitlement" required value="all_access" pattern="[a-z0-9][a-z0-9_.\\-]{1,63}"></label>
<button class="btn" type="submit">Adicionar política (${livemode ? 'Live' : 'Teste'})</button></form>`
    : ''
}`,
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
      ok: `Sincronizado: ${r.products} produtos, ${r.prices} preços.`,
    });
  });

  app.post(`${BASE}/catalog/prices/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^price_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/catalog', { err: 'Preço inválido.' });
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
        ? { ok: enabled ? 'Preço à venda.' : 'Preço retirado da venda.' }
        : { err: 'Preço não pode ser vendido.' },
    );
  });

  app.post(`${BASE}/catalog/policies`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const parsed = z
      .object({
        product: z.string().regex(/^prod_[A-Za-z0-9]+$/),
        app: z.enum(['cs2pro', 'academy', 'community']),
        entitlement: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,63}$/),
      })
      .safeParse(g.body);
    if (!parsed.success) return back(reply, '/catalog', { err: 'Dados inválidos.' });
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
      ok: 'Política salva. Assinaturas existentes são reavaliadas na próxima mudança ou reconciliação.',
    });
  });

  app.post(`${BASE}/catalog/policies/:id`, async (req, reply) => {
    const g = await guardPost(req, reply, 'catalog');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) return back(reply, '/catalog', { err: 'Política inválida.' });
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
        ? { ok: 'Política atualizada e direitos reavaliados.' }
        : { err: 'Política não encontrada.' },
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
    return render(
      reply,
      req,
      s,
      'coupons',
      'Cupons e promo codes',
      `${table(
        ['Cupom', 'Nome', 'Desconto', 'Duração', 'Limite', 'Validade', 'Códigos'],
        coupons.map((c) => [
          `<span class="mono">${e(String(c.stripe_coupon_id))}</span>`,
          e(String(c.name ?? '')),
          c.percent_off
            ? `${e(String(c.percent_off))}%`
            : e(money(c.amount_off as string, c.currency as string)),
          e(
            `${String(c.duration)}${c.duration_in_months ? ` (${String(c.duration_in_months)} meses)` : ''}`,
          ),
          e(String(c.max_redemptions ?? '∞')),
          e(dt(c.redeem_by as string | null)),
          e(String(c.codes ?? '')),
        ]),
      )}
${
  manage
    ? `<h2>Novo cupom (criado na Stripe)</h2>
<form class="inline-form" method="post" action="${BASE}/coupons">${hidden(s)}
<label>Nome<input name="name" required maxlength="40"></label>
<label>Tipo<select name="kind"><option value="percent">percentual</option><option value="amount">valor fixo</option></select></label>
<label>% ou valor (unidade mínima)<input name="value" required inputmode="numeric" pattern="[0-9]+(\\.[0-9]{1,2})?"></label>
<label>Moeda (valor fixo)<input name="currency" maxlength="3" pattern="[a-zA-Z]{3}"></label>
<label>Duração<select name="duration"><option>once</option><option>repeating</option><option>forever</option></select></label>
<label>Meses (repeating)<input name="months" inputmode="numeric" pattern="[0-9]*"></label>
<label>Limite de usos<input name="max" inputmode="numeric" pattern="[0-9]*"></label>
<label>Válido até<input name="redeem_by" type="date"></label>
<label>Promo code<input name="code" required pattern="[A-Za-z0-9_\\-]{3,40}"></label>
<button class="btn" type="submit">Criar</button></form>
<h2>Promo codes</h2>${table(
        ['Código', 'Ativo', ''],
        promos.map((p) => [
          e(p.code),
          p.active ? 'sim' : 'não',
          `<form class="inline-form" method="post" action="${BASE}/coupons/promo/${e(p.stripe_promotion_code_id)}">${hidden(s)}<input type="hidden" name="active" value="${p.active ? 'false' : 'true'}"><button class="btn btn-ghost" type="submit">${p.active ? 'Desativar' : 'Ativar'}</button></form>`,
        ]),
      )}`
    : ''
}`,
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
    if (!parsed.success) return back(reply, '/coupons', { err: 'Dados inválidos.' });
    const d = parsed.data;
    const value = Number(d.value);
    const currency = (d.currency ?? '').toLowerCase();
    if (d.kind === 'percent' && !(value > 0 && value <= 100))
      return back(reply, '/coupons', { err: 'Percentual entre 0 e 100.' });
    if (
      d.kind === 'amount' &&
      (!/^[a-z]{3}$/.test(currency) || !Number.isInteger(value) || value <= 0)
    )
      return back(reply, '/coupons', {
        err: 'Valor fixo exige inteiro em unidade mínima e moeda.',
      });
    const months = d.duration === 'repeating' ? Number(d.months) : null;
    if (d.duration === 'repeating' && !(months && months > 0))
      return back(reply, '/coupons', { err: 'Informe os meses.' });
    const max = d.max ? Number(d.max) : null;
    const redeemBy = d.redeem_by
      ? Math.floor(new Date(`${d.redeem_by}T23:59:59Z`).getTime() / 1000)
      : null;
    if (redeemBy !== null && (!Number.isFinite(redeemBy) || redeemBy * 1000 < Date.now()))
      return back(reply, '/coupons', { err: 'Validade no passado.' });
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
      return back(reply, '/coupons', { ok: `Cupom ${d.code} criado.` });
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
        err: `Stripe recusou: ${err instanceof Error ? err.message : 'erro'}`,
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
    if (!id.success) return back(reply, '/coupons', { err: 'Código inválido.' });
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
    return back(reply, '/coupons', { ok: active ? 'Código ativado.' : 'Código desativado.' });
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
    const canRefund = can(s.roles, 'refund');
    return render(
      reply,
      req,
      s,
      'finance',
      'Financeiro',
      `<p class="hint">Reembolsos nunca são automáticos: exigem papel billing_admin/super_admin, justificativa e ficam auditados.</p>
<h2>Faturas</h2>${table(
        ['Fatura', 'Assinatura', 'Status', 'Devido', 'Pago', 'Reembolsado', 'Data', 'Reembolso'],
        invoices.map((i) => {
          const paid = Number(i.amount_paid ?? 0);
          const left = paid - Number(i.refunded ?? 0);
          return [
            `<span class="mono">${e(i.stripe_invoice_id ?? '')}</span>`,
            `<span class="mono">${e(i.stripe_subscription_id ?? '—')}</span>`,
            e(i.status ?? ''),
            e(money(i.amount_due, i.currency)),
            e(money(i.amount_paid, i.currency)),
            e(money(i.refunded, i.currency)),
            e(dt(i.created_at)),
            canRefund && left > 0 && (i.stripe_charge_id || i.stripe_payment_intent_id)
              ? `<form class="inline-form" method="post" action="${BASE}/invoices/${e(i.stripe_invoice_id ?? '')}/refund">${hidden(s)}
<label>Valor (máx. ${left})<input name="amount" required inputmode="numeric" pattern="[0-9]+" value="${left}"></label>
<label>Justificativa<input name="justification" required minlength="10" maxlength="1000"></label>
<button class="btn btn-danger" type="submit">Reembolsar</button></form>`
              : '',
          ];
        }),
      )}
<h2>Pedidos de reembolso</h2>${table(
        ['Quando', 'Fatura', 'Valor', 'Status', 'Por', 'Justificativa', 'Refund'],
        requests.map((r) => [
          e(dt(r.created_at)),
          `<span class="mono">${e(r.stripe_invoice_id ?? '')}</span>`,
          e(money(r.amount, r.currency)),
          e(r.status ?? ''),
          e(r.admin ?? ''),
          e(r.justification ?? ''),
          `<span class="mono">${e(r.stripe_refund_id ?? '')}</span>`,
        ]),
      )}
<h2>Reembolsos na Stripe</h2>${table(
        ['Refund', 'Status', 'Valor', 'Motivo', 'Assinatura', 'Data'],
        refunds.map((r) => [
          `<span class="mono">${e(r.stripe_refund_id ?? '')}</span>`,
          e(r.status ?? ''),
          e(money(r.amount, r.currency)),
          e(r.reason ?? ''),
          `<span class="mono">${e(r.stripe_subscription_id ?? '')}</span>`,
          e(dt(r.created_at)),
        ]),
      )}`,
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
        err: 'Valor e justificativa (10+ caracteres) são obrigatórios.',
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
      return back(reply, '/finance', { err: 'Fatura sem pagamento reembolsável.' });
    if (amount.data > Number(inv.amount_paid) - Number(inv.refunded))
      return back(reply, '/finance', { err: 'Valor acima do saldo reembolsável.' });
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
      return back(reply, '/finance', { ok: `Reembolso ${String(refund.id)} criado na Stripe.` });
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
      return back(reply, '/finance', { err: `Stripe recusou: ${msg}` });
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
      'disputes',
      'Disputas e chargebacks',
      `<p class="hint">Disputa aberta suspende só os direitos da assinatura afetada. Restaurar exige revisão e nota.</p>
${table(
  ['Disputa', 'Status', 'Valor', 'Motivo', 'Assinatura', 'Retenção', 'Revisão', ''],
  rows.map((d) => [
    `<span class="mono">${e(String(d.stripe_dispute_id))}</span>`,
    e(String(d.status)),
    e(money(d.amount as string, d.currency as string)),
    e(String(d.reason ?? '')),
    d.stripe_subscription_id
      ? `<a class="mono" href="${BASE}/subscriptions/${e(String(d.stripe_subscription_id))}">${e(String(d.stripe_subscription_id))}</a>`
      : '— (sem fatura vinculada)',
    d.dispute_hold ? '<span class="badge badge-warn">retida</span>' : 'não',
    e(d.reviewed_at ? `${dt(d.reviewed_at as string)} · ${String(d.review_note ?? '')}` : '—'),
    review && d.dispute_hold
      ? `<form class="inline-form" method="post" action="${BASE}/disputes/${e(String(d.stripe_dispute_id))}/restore">${hidden(s)}<label>Nota da revisão<input name="note" required minlength="10" maxlength="500"></label><button class="btn" type="submit">Restaurar acesso</button></form>`
      : '',
  ]),
)}`,
    );
  });

  app.post(`${BASE}/disputes/:id/restore`, async (req, reply) => {
    const g = await guardPost(req, reply, 'dispute_review');
    if (!g) return reply;
    const id = z
      .string()
      .regex(/^dp_[A-Za-z0-9]+$/)
      .safeParse((req.params as { id: string }).id);
    const note = z.string().trim().min(10).max(500).safeParse(g.body.note);
    if (!id.success || !note.success)
      return back(reply, '/disputes', { err: 'Nota obrigatória (10+ caracteres).' });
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
      ok ? { ok: 'Acesso restaurado.' } : { err: 'Disputa sem assinatura vinculada.' },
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
      'entitlements',
      'Entitlements',
      `<form class="inline-form" method="get"><label>E-mail do GamePro ID<input name="email" value="${e(q)}"></label><button class="btn btn-ghost" type="submit">Buscar</button></form>
${table(
  ['App', 'Direito', 'Fonte', 'Status', 'Início', 'Fim', ...(q ? [] : ['Usuário']), ''],
  rows.map((r) => [
    e(r.app_key ?? ''),
    e(r.entitlement_key ?? ''),
    e(`${r.source_type ?? ''}:${r.source_id ?? ''}`),
    e(r.status ?? ''),
    e(dt(r.starts_at)),
    e(dt(r.ends_at)),
    ...(q ? [] : [e(r.email ?? '')]),
    manual && r.source_type === 'manual' && (r.status === 'active' || r.status === 'grace')
      ? `<form class="inline-form" method="post" action="${BASE}/entitlements/${e(r.id ?? '')}/revoke">${hidden(s)}<label>Justificativa<input name="reason" required minlength="10" maxlength="300"></label><button class="btn btn-ghost" type="submit">Revogar</button></form>`
      : '',
  ]),
)}
${
  manual
    ? `<h2>Concessão manual (cortesia, parceiro, suporte)</h2>
<form class="inline-form" method="post" action="${BASE}/entitlements">${hidden(s)}
<label>E-mail do GamePro ID<input name="email" type="email" required></label>
<label>App<select name="app"><option>cs2pro</option><option>academy</option><option>community</option></select></label>
<label>Direito<input name="entitlement" required value="all_access"></label>
<label>Até (opcional)<input name="ends_at" type="date"></label>
<label>Justificativa<input name="reason" required minlength="10" maxlength="300"></label>
<button class="btn" type="submit">Conceder</button></form>`
    : ''
}`,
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
    if (!parsed.success) return back(reply, '/entitlements', { err: 'Dados inválidos.' });
    const userId = await userByEmail(parsed.data.email);
    if (!userId) return back(reply, '/entitlements', { err: 'Nenhum GamePro ID com esse e-mail.' });
    const ends = parsed.data.ends_at ? new Date(`${parsed.data.ends_at}T23:59:59Z`) : null;
    if (ends && (Number.isNaN(ends.getTime()) || ends.getTime() < Date.now()))
      return back(reply, '/entitlements', { err: 'Data final inválida.' });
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
    return back(reply, '/entitlements', { ok: 'Direito concedido.' });
  });

  app.post(`${BASE}/entitlements/:id/revoke`, async (req, reply) => {
    const g = await guardPost(req, reply, 'entitlements_manual');
    if (!g) return reply;
    const id = uuidSchema.safeParse((req.params as { id: string }).id);
    const reason = reasonSchema.safeParse(g.body.reason);
    if (!id.success || !reason.success)
      return back(reply, '/entitlements', { err: 'Justificativa obrigatória.' });
    const ok = await db.transaction(async (tx) => {
      const [row] = await tx.query<{ status: string }>(
        `update entitlement_grants set status = 'revoked', updated_at = now()
          where id = $1 and source_type = 'manual' and status in ('active', 'grace')
          returning (select status from entitlement_grants where id = $1) as status`,
        [id.data],
      );
      if (!row) return false;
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
        ? { ok: 'Direito revogado.' }
        : { err: 'Só concessões manuais ativas podem ser revogadas aqui.' },
    );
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
      'events',
      'Eventos Stripe',
      `<form class="inline-form" method="get"><label>Status<select name="status"><option value="">todos</option>${['received', 'processed', 'ignored', 'failed', 'dead'].map((v) => `<option${v === status ? ' selected' : ''}>${v}</option>`).join('')}</select></label><button class="btn btn-ghost" type="submit">Filtrar</button></form>
${table(
  ['Evento', 'Tipo', 'Status', 'Tentativas', 'Erro', 'Recebido', 'Processado', ''],
  rows.map((r) => [
    `<span class="mono">${e(String(r.stripe_event_id))}</span>`,
    e(String(r.type)),
    e(String(r.status)),
    e(String(r.attempts)),
    e(String(r.last_error ?? '')),
    e(dt(r.received_at as string)),
    e(dt(r.processed_at as string | null)),
    reprocess && (r.status === 'dead' || r.status === 'failed')
      ? `<form class="inline-form" method="post" action="${BASE}/events/${e(String(r.id))}/reprocess">${hidden(s)}<button class="btn btn-ghost" type="submit">Reprocessar</button></form>`
      : '',
  ]),
)}`,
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
    if (!id.success) return back(reply, '/events', { err: 'Evento inválido.' });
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
      rows.length ? { ok: 'Evento recolocado na fila.' } : { err: 'Evento não está em falha.' },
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
      'reconcile',
      'Reconciliação com a Stripe',
      `${can(s.roles, 'reconcile') ? `<form class="inline-form" method="post" action="${BASE}/reconcile">${hidden(s)}<button class="btn" type="submit">Reconciliar agora</button></form>` : ''}
<p class="hint">Também roda automaticamente a cada 6 horas. Lê a Stripe e corrige o espelho local; nunca escreve na Stripe.</p>
${table(
  ['Run', 'Início', 'Fim', 'Status', 'Verificadas', 'Divergentes', 'Detalhes'],
  runs.map((r) => [
    e(String(r.id)),
    e(dt(r.started_at as string)),
    e(dt(r.finished_at as string | null)),
    e(String(r.status)),
    e(String(r.checked)),
    e(String(r.drift)),
    `<span class="mono">${e(JSON.stringify(r.details).slice(0, 300))}</span>`,
  ]),
)}`,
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
      return back(reply, '/reconcile', { ok: `Verificadas ${r.checked}; corrigidas ${r.drift}.` });
    } catch (err) {
      return back(reply, '/reconcile', {
        err: `Falhou: ${err instanceof Error ? err.message : 'erro'}`,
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
      ? `<h2>Run ${runId} · <a href="${BASE}/migration/${runId}.csv">baixar CSV</a></h2>${table(
          [
            'Assinatura',
            'E-mail',
            'Status',
            'Moeda',
            'Valor',
            'Ciclo',
            'Período até',
            'Ação',
            'Divergências',
          ],
          detail.rows
            .slice(0, 500)
            .map((r) => [
              `<span class="mono">${e(String(r.subscription))}</span>`,
              e(String(r.email ?? '—')),
              e(String(r.status)),
              e(String(r.currency ?? '')),
              e(r.amount === null ? '—' : money(r.amount as number, r.currency as string)),
              e(String(r.interval ?? '')),
              e(dt(r.currentPeriodEnd as string | null)),
              e(String(r.action)),
              e((r.issues as string[]).join(', ')),
            ]),
        )}`
      : '';
    const importAllowed = opts.legacyImportEnabled;
    return render(
      reply,
      req,
      s,
      'migration',
      'Migração dos assinantes do WordPress',
      `<p class="hint">Lê assinaturas e clientes da Stripe (somente leitura). Não cria cobranças, não altera contratos e não cancela assinaturas. Rode a simulação, revise as divergências e só então importe.</p>
<form class="inline-form" method="post" action="${BASE}/migration/simulate">${hidden(s)}<button class="btn" type="submit">Simular migração</button></form>
${
  importAllowed
    ? `<form class="inline-form" method="post" action="${BASE}/migration/import">${hidden(s)}
<label>Digite IMPORTAR para confirmar<input name="confirm" required></label>
<label><input type="checkbox" name="invites" value="yes"> Enviar convites (criação de senha) às contas novas</label>
<button class="btn btn-danger" type="submit">Importar</button></form>`
    : '<p class="hint">Importação bloqueada neste ambiente (BILLING_LEGACY_IMPORT ≠ enabled). Em produção, só após o plano de transição aprovado.</p>'
}
${table(
  ['Run', 'Modo', 'Status', 'Início', 'Resumo', ''],
  runs.map((r) => [
    e(String(r.id)),
    e(String(r.mode)),
    e(String(r.status)),
    e(dt(r.started_at as string)),
    `<span class="mono">${e(JSON.stringify(r.summary).slice(0, 400))}</span>`,
    `<a href="${BASE}/migration?run=${e(String(r.id))}">ver</a>`,
  ]),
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
        return back(reply, '/migration', { err: 'Importação bloqueada ou não confirmada.' });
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
          graceDays: opts.graceDays,
          sendInvites: mode === 'import' && g.body.invites === 'yes',
          ctx: opts.ctx,
        });
        return reply.redirect(
          `${BASE}/migration?run=${r.runId}&ok=${encodeURIComponent(`${mode === 'simulate' ? 'Simulação' : 'Importação'}: ${r.summary.total} assinaturas, ${r.summary.issues} com divergência.`)}`,
          303,
        );
      } catch (err) {
        return back(reply, '/migration', {
          err: `Falhou: ${err instanceof Error ? err.message : 'erro'}`,
        });
      }
    });
  }

  // ───────────────────────────── Relatórios (CSV) ─────────────────────────────
  app.get(`${BASE}/reports`, async (req, reply) => {
    const s = await guard(req, reply, 'finance');
    if (!s) return reply;
    const links = ['subscriptions', 'invoices', 'refunds', 'metrics']
      .map((r) => `<li><a href="${BASE}/reports/${r}.csv">${r}.csv</a></li>`)
      .join('');
    return render(
      reply,
      req,
      s,
      'reports',
      'Relatórios',
      `<p class="hint">CSV por moeda, sem dados de cartão. Cada download é auditado.</p><ul>${links}</ul>`,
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
    return render(
      reply,
      req,
      s,
      'settings',
      'Configurações comerciais',
      `<form class="inline-form" method="post" action="${BASE}/settings">${hidden(s)}
<label>Dias de trial (0 = sem trial)<input name="trial_days" inputmode="numeric" pattern="[0-9]+" value="${e(String(get('trial_days') ?? 0))}"></label>
<label>Checkout aberto<select name="checkout_open"><option value="true"${get('checkout_open') === true ? ' selected' : ''}>sim</option><option value="false"${get('checkout_open') === false ? ' selected' : ''}>não</option></select></label>
<button class="btn" type="submit">Salvar</button></form>
<p class="hint">Carência por inadimplência: ${opts.graceDays} dias (variável BILLING_GRACE_DAYS, decisão do dono).</p>`,
    );
  });

  app.post(`${BASE}/settings`, async (req, reply) => {
    const g = await guardPost(req, reply, 'settings');
    if (!g) return reply;
    const trial = z.coerce.number().int().min(0).max(90).safeParse(g.body.trial_days);
    const open = g.body.checkout_open === 'true';
    if (!trial.success) return back(reply, '/settings', { err: 'Trial entre 0 e 90 dias.' });
    await db.query(
      `update billing_settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1`,
      ['trial_days', JSON.stringify(trial.data), g.session.user.id],
    );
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
      { trial_days: trial.data, checkout_open: open },
    );
    return back(reply, '/settings', { ok: 'Configurações salvas.' });
  });

  // ───────────────────────────── Minha segurança ─────────────────────────────
  app.get(`${BASE}/security`, async (req, reply) => {
    const s = await guard(req, reply, 'view');
    if (!s) return reply;
    const on = s.user.mfa_email_enabled;
    return render(
      reply,
      req,
      s,
      'security',
      'Minha segurança',
      `<dl class="kv">
<dt>Verificação em duas etapas (código por e-mail)</dt><dd><span class="badge ${on ? 'badge-ok' : 'badge-warn'}">${on ? 'ativa' : 'desligada'}</span></dd>
<dt>Esta sessão</dt><dd>${s.roles.length ? e(s.roles.join(', ')) : ''} · ${on ? 'entrou com código' : 'entrou só com senha'}</dd>
</dl>
<p class="hint">Opcional, mas recomendado para contas administrativas: com ela ativa, todo login no GamePro ID pede também um código enviado ao seu e-mail, e o Admin só abre em sessões que usaram o código.</p>
<a class="btn" href="/account/security?lang=pt-BR">${on ? 'Gerenciar verificação em duas etapas' : 'Ativar verificação em duas etapas'}</a>`,
    );
  });

  // ───────────────────────────── Papéis ─────────────────────────────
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
      'roles',
      'Papéis administrativos',
      `${table(
        ['E-mail', 'Papel', 'MFA', 'Desde', ''],
        rows.map((r) => [
          e(r.email ?? ''),
          e(r.role ?? ''),
          r.mfa === 'true' ? 'ligado' : '<span class="badge badge-warn">desligado</span>',
          e(dt(r.granted_at)),
          `<form class="inline-form" method="post" action="${BASE}/roles/revoke">${hidden(s)}<input type="hidden" name="email" value="${e(r.email ?? '')}"><input type="hidden" name="role" value="${e(r.role ?? '')}"><button class="btn btn-ghost" type="submit">Revogar</button></form>`,
        ]),
      )}
<form class="inline-form" method="post" action="${BASE}/roles/grant">${hidden(s)}
<label>E-mail do GamePro ID<input name="email" type="email" required></label>
<label>Papel<select name="role">${ADMIN_ROLES.map((r) => `<option>${r}</option>`).join('')}</select></label>
<button class="btn" type="submit">Conceder</button></form>`,
    );
  });

  for (const op of ['grant', 'revoke'] as const) {
    app.post(`${BASE}/roles/${op}`, async (req, reply) => {
      const g = await guardPost(req, reply, 'roles');
      if (!g) return reply;
      const parsed = z.object({ email: z.email(), role: z.enum(ADMIN_ROLES) }).safeParse(g.body);
      if (!parsed.success) return back(reply, '/roles', { err: 'Dados inválidos.' });
      const userId = await userByEmail(parsed.data.email);
      if (!userId) return back(reply, '/roles', { err: 'Nenhum GamePro ID com esse e-mail.' });
      if (op === 'revoke' && userId === g.session.user.id && parsed.data.role === 'super_admin')
        return back(reply, '/roles', { err: 'Não é possível revogar o próprio super_admin.' });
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
      return back(reply, '/roles', changed ? { ok: 'Papel atualizado.' } : { err: 'Nada mudou.' });
    });
  }
}
