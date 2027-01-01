/**
 * Administração de membros do GamePro ID (/account/admin).
 *
 * Funções escolhidas a partir de painéis de identidade e SaaS (Clerk, Logto, Authgear, MakerKit, WorkOS):
 * diretório com busca e filtros, ficha do membro (perfil, IP de cadastro e último IP, sessões, apps
 * conectados, acessos pagos, histórico de login), bloquear/desbloquear com motivo (e encerrar sessões na
 * hora), encerrar sessões, criar membro com convite por e-mail, reenviar verificação, enviar redefinição de
 * senha, marcar e-mail como verificado, desligar a MFA de quem perdeu o e-mail, notas internas, exportar
 * CSV e trilha de auditoria de toda ação. Sem "personificar usuário" (entrar como outra pessoa) e sem apagar
 * contas: as duas coisas ficam fora por segurança e para não destruir histórico.
 *
 * Regras: só papéis com `users_view`; ações exigem `users_manage`; IPs exigem `users_ips`. Ninguém age sobre
 * a própria conta, e só super_admin age sobre quem tem papel administrativo. POST exige mesma origem e token
 * anti-CSRF. Textos no idioma escolhido no seletor (função a, traduções em i18n/admin-translations.ts).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import { sendVerificationEmail } from '../account/routes.js';
import { sessionUser } from '../billing/account-routes.js';
import { effectiveEntitlements } from '../billing/entitlements.js';
import { getPaymentMode, type PaymentMode } from '../billing/payment-mode.js';
import {
  createClient,
  rotateClientSecret,
  newClientSchema,
  redirectUriAllowed,
} from '../identity/clients.js';
import { globalLogout, productLogout } from '../identity/global-logout.js';
import {
  listAppAccess,
  setAppAccess,
  setProductRule,
  type LaunchStatus,
} from '../identity/app-access.js';
import { toCsv } from '../billing/metrics.js';
import { MEMBER_PLAN_SQL, memberApps, type MemberApp, type MemberPlan } from './member-access.js';
import { can, rolesOf, type AdminRole, type Permission } from '../billing/rbac.js';
import type { Db, SqlParam } from '../db/db.js';
import { countryName, isCountry } from '../i18n/countries.js';
import { ACCOUNT_SETUP_TTL_SECONDS, issueToken } from '../identity/tokens.js';
import {
  createPasswordlessUser,
  findUserByPublicId,
  LOCALES,
  normalizeEmail,
  type Locale,
  type UserRecord,
} from '../identity/users.js';
import {
  accountPage,
  alertBox,
  countryField,
  countryLabel,
  escapeHtml as e,
  hudCard,
  hudHead,
  statTiles,
} from '../interaction/html.js';
import { LANGUAGE_NAMES } from '../i18n/messages.js';
import { a, adminDate } from '../i18n/admin-text.js';
import { pageLocale } from '../i18n/page-locale.js';
import { currentLocale } from '../lib/request-context.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { enqueueEmail, type MailConfig } from '../mail/outbox.js';
import type { SecretBox } from '../lib/secret-box.js';
import { hexAvatar } from '../ui/art.js';

export interface MembersAdminOptions {
  issuer: string;
  mail: MailConfig;
  csrfKey: string;
  maxSessionAgeSeconds?: number;
  /** Cifra dos segredos de client OIDC. */
  box: SecretBox;
}

interface Session {
  user: UserRecord;
  roles: AdminRole[];
  csrf: string;
  locale: Locale;
}

const BASE = '/account/admin';
const PAGE_SIZE = 50;
const SIGN_OUT = '/oauth/logout?client_id=gamepro-account';
/** Tipos de dado do oidc-provider ligados a uma conta (sessões, consentimentos e tokens). */

const dt = (v: string | null | undefined) => adminDate(v);

const flagName = (code: string | null) =>
  code ? countryLabel(currentLocale(), code) : '<span class="hint">—</span>';

/** País compacto para tabelas: bandeira + sigla (nome completo no título). */
const flagCode = (code: string | null) =>
  code
    ? `<span class="country-code" title="${e(countryName(code, currentLocale()))}"><img class="flag" src="/assets/flags/${e(code.toLowerCase())}.svg" alt="" aria-hidden="true" width="640" height="480">${e(code)}</span>`
    : '<span class="hint">—</span>';

function statusBadge(status: string): string {
  if (status === 'active') return `<span class="badge badge-ok">${a('Ativo')}</span>`;
  if (status === 'suspended') return `<span class="badge badge-danger">${a('Bloqueado')}</span>`;
  if (status === 'locked') return `<span class="badge badge-warn">${a('Travado')}</span>`;
  return `<span class="badge badge-warn">${e(status)}</span>`;
}

interface MemberRow {
  id: string;
  public_id: string;
  status: string;
  display_name: string;
  email: string;
  verified: boolean;
  mfa: boolean;
  country: string | null;
  created_at: string;
  last_login_at: string | null;
  signup_ip: string | null;
  last_ip: string | null;
  roles: string | null;
  plan: MemberPlan;
}

const PLAN_CSV: Record<MemberPlan, string> = {
  paid: 'pago',
  trial: 'teste gratis',
  free: 'gratuito',
};

/** Uma tag por produto em que a pessoa entra, cada um com a sua cor. */
const appBadges = (apps: MemberApp[]) =>
  apps.map((x) => `<span class="badge badge-app-${e(x.key)}">${e(x.label)}</span>`).join('');

const MEMBER_SELECT = `
  select u.id, u.public_id, u.status, p.display_name, e.email, (e.verified_at is not null) as verified,
         u.mfa_email_enabled as mfa, p.country, u.created_at, u.last_login_at,
         host(u.signup_ip) as signup_ip, host(u.last_ip) as last_ip,
         (select string_agg(r.role, ', ' order by r.role) from admin_role_assignments r
           where r.user_id = u.id and r.revoked_at is null) as roles,
         ${MEMBER_PLAN_SQL} as plan
    from users u
    join user_profiles p on p.user_id = u.id
    join user_emails e on e.user_id = u.id and e.is_primary`;

const filterSchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  status: z.enum(['all', 'active', 'suspended']).optional().default('all'),
  verified: z.enum(['all', 'yes', 'no']).optional().default('all'),
  mfa: z.enum(['all', 'yes', 'no']).optional().default('all'),
  plan: z.enum(['all', 'paid', 'trial', 'free']).optional().default('all'),
  staff: z.enum(['all', 'yes']).optional().default('all'),
  locale: z
    .enum(['all', ...LOCALES])
    .optional()
    .default('all'),
  country: z
    .string()
    .regex(/^(all|none|[A-Z]{2})$/)
    .optional()
    .default('all'),
  sort: z.enum(['new', 'old', 'login', 'name']).optional().default('new'),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
});
type Filters = z.infer<typeof filterSchema>;

function buildWhere(f: Filters, ips: boolean): { sql: string; params: SqlParam[] } {
  const where: string[] = [];
  const params: SqlParam[] = [];
  const q = f.q.trim();
  if (q) {
    if (ips && isIP(q)) {
      params.push(q);
      where.push(`(u.signup_ip = $${params.length}::inet or u.last_ip = $${params.length}::inet)`);
    } else if (/^[A-Za-z0-9]{6}$/.test(q)) {
      params.push(q, `%${q.toLowerCase()}%`);
      where.push(
        `(u.public_id = $${params.length - 1} or e.email_normalized like $${params.length} or lower(p.display_name) like $${params.length})`,
      );
    } else {
      params.push(`%${q.toLowerCase().replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
      where.push(
        `(e.email_normalized like $${params.length} or lower(p.display_name) like $${params.length})`,
      );
    }
  }
  if (f.status !== 'all') {
    params.push(f.status);
    where.push(`u.status = $${params.length}`);
  }
  if (f.verified !== 'all') {
    where.push(f.verified === 'yes' ? 'e.verified_at is not null' : 'e.verified_at is null');
  }
  if (f.mfa !== 'all')
    where.push(f.mfa === 'yes' ? 'u.mfa_email_enabled' : 'not u.mfa_email_enabled');
  if (f.plan !== 'all') {
    params.push(f.plan);
    where.push(`${MEMBER_PLAN_SQL} = $${params.length}`);
  }
  if (f.staff === 'yes') {
    where.push(
      'exists (select 1 from admin_role_assignments r where r.user_id = u.id and r.revoked_at is null)',
    );
  }
  if (f.locale !== 'all') {
    params.push(f.locale);
    where.push(`p.preferred_locale = $${params.length}`);
  }
  if (f.country === 'none') where.push('p.country is null');
  else if (f.country !== 'all') {
    params.push(f.country);
    where.push(`p.country = $${params.length}`);
  }
  where.push(`u.status <> 'deleted'`);
  return { sql: `where ${where.join(' and ')}`, params };
}

const ORDER: Record<Filters['sort'], string> = {
  new: 'u.created_at desc',
  old: 'u.created_at asc',
  login: 'u.last_login_at desc nulls last',
  name: 'lower(p.display_name) asc',
};

export function registerMembersAdmin(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  opts: MembersAdminOptions,
): void {
  const issuerOrigin = new URL(opts.issuer).origin;
  const maxAge = opts.maxSessionAgeSeconds ?? 12 * 3600;
  const csrfFor = (userId: string, loginTs: number) =>
    createHmac('sha256', opts.csrfKey)
      .update(`members-csrf:${userId}:${loginTs}`)
      .digest('base64url');

  function page(
    reply: FastifyReply,
    code: number,
    active: 'admin' | 'members' | 'products' | 'clients',
    title: string,
    body: string,
  ) {
    return reply
      .code(code)
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(
        accountPage({
          locale: currentLocale(),
          active,
          title,
          content: body,
          signOutHref: SIGN_OUT,
        }),
      );
  }

  /** Mesmas exigências do Admin de cobrança: papel, MFA usada no login (se ativa) e login com até 12 h. */
  async function guard(
    req: FastifyRequest,
    reply: FastifyReply,
    perm: Permission,
  ): Promise<Session | null> {
    const s = await sessionUser(provider, db, req, reply);
    if (!s) {
      await reply.redirect('/account/login', 303);
      return null;
    }
    const locale = pageLocale(req, s.user.preferred_locale);
    const roles = await rolesOf(db, s.user.id);
    const deny = async (code: number, msg: string, reason: string) => {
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
      await page(
        reply,
        code,
        'admin',
        a('Acesso negado'),
        `${hudHead(a('Administração'), a('Acesso negado'))}${alertBox('error', msg)}`,
      );
      return null;
    };
    if (!can(roles, 'users_view'))
      return deny(403, a('Sua conta não tem acesso à administração de membros.'), 'no_role');
    if (s.user.mfa_email_enabled && !s.amr.includes('otp')) {
      return deny(
        403,
        a(
          'Sua conta tem verificação em duas etapas: saia e entre de novo usando o código do e-mail.',
        ),
        'mfa_session_required',
      );
    }
    if (Date.now() / 1000 - s.loginTs > maxAge) {
      return deny(401, a('Sessão administrativa expirada. Saia e entre de novo.'), 'stale_login');
    }
    if (!can(roles, perm)) return deny(403, a('Sua função não permite esta ação.'), 'permission');
    return { user: s.user, roles, csrf: csrfFor(s.user.id, s.loginTs), locale };
  }

  async function guardPost(
    req: FastifyRequest,
    reply: FastifyReply,
    perm: Permission,
  ): Promise<{ s: Session; body: Record<string, unknown> } | null> {
    if (!sameOriginRequest(req, issuerOrigin)) {
      await reply.code(403).send({ error: 'forbidden' });
      return null;
    }
    const s = await guard(req, reply, perm);
    if (!s) return null;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const token = typeof body._csrf === 'string' ? body._csrf : '';
    if (!(
      token.length === s.csrf.length && timingSafeEqual(Buffer.from(token), Buffer.from(s.csrf))
    )) {
      await reply.code(403).send({ error: 'csrf' });
      return null;
    }
    return { s, body };
  }

  const hidden = (s: Session) => `<input type="hidden" name="_csrf" value="${e(s.csrf)}">`;
  const flash = (req: FastifyRequest) => {
    const q = req.query as { ok?: unknown; err?: unknown };
    if (typeof q.ok === 'string') return alertBox('success', q.ok.slice(0, 200));
    if (typeof q.err === 'string') return alertBox('error', q.err.slice(0, 200));
    return '';
  };
  const back = (reply: FastifyReply, path: string, msg: { ok?: string; err?: string }) =>
    reply.redirect(
      `${path}?${new URLSearchParams(msg.ok ? { ok: msg.ok } : { err: msg.err ?? a('Erro') })}`,
      303,
    );

  async function adminAudit(
    s: Session,
    req: FastifyRequest,
    action: string,
    targetId: string,
    outcome: 'success' | 'failure' | 'denied',
    metadata: Record<string, unknown> = {},
  ) {
    await audit(db, {
      actorUserId: s.user.id,
      actorType: 'admin',
      action,
      targetType: 'user',
      targetId,
      outcome,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      metadata,
    });
  }

  // ───────────────────────── Painel ─────────────────────────
  app.get(BASE, async (req, reply) => {
    const s = await guard(req, reply, 'users_view');
    if (!s) return reply;
    const [m] = await db.query<{
      total: number;
      active: number;
      blocked: number;
      new24: number;
      new7: number;
      seen24: number;
      verified: number;
      mfa: number;
      staff: number;
    }>(
      `select count(*)::int as total,
              count(*) filter (where u.status = 'active')::int as active,
              count(*) filter (where u.status = 'suspended')::int as blocked,
              count(*) filter (where u.created_at > now() - interval '1 day')::int as new24,
              count(*) filter (where u.created_at > now() - interval '7 days')::int as new7,
              count(*) filter (where u.last_login_at > now() - interval '1 day')::int as seen24,
              count(*) filter (where e.verified_at is not null)::int as verified,
              count(*) filter (where u.mfa_email_enabled)::int as mfa,
              (select count(distinct r.user_id) from admin_role_assignments r where r.revoked_at is null)::int as staff
         from users u join user_emails e on e.user_id = u.id and e.is_primary
        where u.status <> 'deleted'`,
    );
    const total = m?.total ?? 0;
    const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : '—');
    const countries = await db.query<{ country: string; n: number }>(
      `select p.country, count(*)::int as n from user_profiles p join users u on u.id = p.user_id
        where p.country is not null and u.status <> 'deleted' group by p.country order by n desc limit 6`,
    );
    const recent = await db.query<MemberRow>(
      `${MEMBER_SELECT} where u.status <> 'deleted' order by u.created_at desc limit 6`,
    );
    const actions = await db.query<{
      occurred_at: string;
      action: string;
      outcome: string;
      actor: string | null;
      target: string | null;
    }>(
      `select a.occurred_at, a.action, a.outcome,
              (select p.display_name from user_profiles p where p.user_id = a.actor_user_id) as actor,
              (select u.public_id from users u where u.id::text = a.target_id) as target
         from audit_logs a where a.action like 'admin.member.%' order by a.occurred_at desc limit 8`,
    );
    const big = (n: number | string) => `<span class="big">${e(String(n))}</span>`;
    const body = `${hudHead(`${a('Administração')} // GamePro ID`, a('Centro de comando'), a('Membros, acessos e segurança do ecossistema.'), 'HQ')}
${statTiles([
  { icon: 'users', label: a('Membros'), value: big(total), tone: 'ct' },
  { icon: 'bolt', label: a('Ativos nas últimas 24 h'), value: big(m?.seen24 ?? 0), tone: 'ok' },
  {
    icon: 'userPlus',
    label: a('Novos (24 h / 7 dias)'),
    value: big(`${m?.new24 ?? 0} / ${m?.new7 ?? 0}`),
  },
  { icon: 'ban', label: a('Bloqueados'), value: big(m?.blocked ?? 0), tone: 't' },
  { icon: 'mail', label: a('E-mail verificado'), value: big(pct(m?.verified ?? 0)) },
  { icon: 'shield', label: a('Com MFA'), value: big(pct(m?.mfa ?? 0)) },
  { icon: 'crown', label: a('Equipe (com função)'), value: big(m?.staff ?? 0) },
])}
<div class="action-grid">
  <a class="btn" href="${BASE}/members">${a('Ver todos os membros')}</a>
  ${can(s.roles, 'users_manage') ? `<a class="btn btn-ghost" href="${BASE}/members/new">${a('Criar membro')}</a>` : ''}
</div>
${hudCard(
  a('Cadastros recentes'),
  recent.length
    ? `<div class="table-wrap"><table class="data"><tbody>${recent
        .map(
          (r) =>
            `<tr><td>${memberCell(r)}</td><td>${flagName(r.country)}</td><td>${statusBadge(r.status)}</td><td class="num">${dt(r.created_at)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : `<p class="hint">${a('Nenhum membro ainda.')}</p>`,
  { icon: 'userPlus', tag: 'SPAWN' },
)}
${hudCard(
  a('Países'),
  countries.length
    ? `<ul class="chips">${countries.map((c) => `<li class="chip">${countryLabel(currentLocale(), c.country)} · ${c.n}</li>`).join('')}</ul>`
    : `<p class="hint">${a('Sem países informados.')}</p>`,
  { icon: 'globe', tag: 'MAP' },
)}
${hudCard(
  a('Últimas ações da equipe'),
  actions.length
    ? `<ul class="timeline">${actions
        .map(
          (x) =>
            `<li class="${x.outcome === 'success' ? '' : 'fail'}"><time>${dt(x.occurred_at)}</time><span>${e(actionLabel(x.action))}${x.target ? ` · <a href="${BASE}/members/${e(x.target)}"><code>${e(x.target)}</code></a>` : ''}</span><span class="hint">${e(x.actor ?? a('sistema'))}</span></li>`,
        )
        .join('')}</ul>`
    : `<p class="hint">${a('Nenhuma ação registrada.')}</p>`,
  { icon: 'clock', tag: 'KILLFEED' },
)}`;
    return page(reply, 200, 'admin', 'Administração', body);
  });

  // ───────────────────────── Lista ─────────────────────────
  app.get(`${BASE}/members`, async (req, reply) => {
    const s = await guard(req, reply, 'users_view');
    if (!s) return reply;
    const parsed = filterSchema.safeParse(req.query ?? {});
    const f: Filters = parsed.success ? parsed.data : filterSchema.parse({});
    const ips = can(s.roles, 'users_ips');
    const { sql, params } = buildWhere(f, ips);
    const [cnt] = await db.query<{ n: number }>(
      `select count(*)::int as n from users u join user_profiles p on p.user_id = u.id
         join user_emails e on e.user_id = u.id and e.is_primary ${sql}`,
      params,
    );
    const total = cnt?.n ?? 0;
    const rows = await db.query<MemberRow>(
      `${MEMBER_SELECT} ${sql} order by ${ORDER[f.sort]} limit ${PAGE_SIZE} offset ${(f.page - 1) * PAGE_SIZE}`,
      params,
    );
    const apps = await memberApps(
      db,
      rows.map((r) => r.id),
    );
    const qs = (over: Partial<Filters>) =>
      new URLSearchParams(
        Object.entries({ ...f, ...over }).map(([k, v]) => [k, String(v)]),
      ).toString();
    const opt = (name: string, current: string, values: [string, string][]) =>
      `<select name="${name}" id="f-${name}">${values
        .map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${l}</option>`)
        .join('')}</select>`;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const manageAny = can(s.roles, 'users_manage') || can(s.roles, 'apps_access');
    const box = (r: MemberRow) =>
      manageAny
        ? `<td class="pick"><input type="checkbox" name="ids" value="${e(r.public_id)}" form="bulk" aria-label="${e(a('Selecionar {name}', { name: r.display_name }))}"></td>`
        : '';
    const table = rows.length
      ? `<div class="table-wrap"><table class="data"><thead><tr>${manageAny ? `<th class="pick"><input type="checkbox" data-select-all="ids" aria-label="${e(a('Selecionar todos desta página'))}"></th>` : ''}<th>${a('Membro')}</th><th>${a('Status e acesso')}</th><th>${a('Cadastro')}</th><th>${a('Último acesso')}</th></tr></thead><tbody>${rows
          .map(
            (r) =>
              `<tr>${box(r)}<td>${memberCell(r, true)}</td><td><div class="badge-stack">${statusBadge(r.status)}${appBadges(apps.get(r.id) ?? [])}</div></td>
<td class="when">${dt(r.created_at)}${ips && r.signup_ip ? `<br><span class="ip">${e(r.signup_ip)}</span>` : ''}</td>
<td class="when">${dt(r.last_login_at)}${ips && r.last_ip ? `<br><span class="ip">${e(r.last_ip)}</span>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : `<p class="empty-state">${a('Nenhum membro encontrado com esses filtros.')}</p>`;
    const countries = await db.query<{ country: string }>(
      'select distinct country from user_profiles where country is not null order by country',
    );
    const products = await db.query<{ app_key: string; name: string }>(
      'select app_key, name from billing_applications order by sort_order, app_key',
    );
    const bulk = manageAny
      ? hudCard(
          a('Ações em massa'),
          `<form id="bulk" class="form-grid bulk-form" method="post" action="${BASE}/members/bulk" data-confirm="${e(a('Aplicar a ação aos membros selecionados?'))}">${hidden(s)}
  <div class="field"><label for="b-action">${a('Ação')}</label><select id="b-action" name="action" required>
    ${can(s.roles, 'apps_access') ? `<option value="app-allow">${a('Liberar produto')}</option><option value="app-deny">${a('Bloquear produto')}</option><option value="app-default">${a('Produto: voltar à regra padrão')}</option>` : ''}
    ${can(s.roles, 'users_manage') ? `<option value="revoke-sessions">${a('Encerrar sessões')}</option><option value="block">${a('Bloquear conta')}</option><option value="unblock">${a('Desbloquear conta')}</option>` : ''}
  </select></div>
  <div class="field"><label for="b-app">${a('Produto')}</label><select id="b-app" name="app">${products.map((x) => `<option value="${e(x.app_key)}">${e(x.name)}</option>`).join('')}</select></div>
  <div class="field grow"><label for="b-reason">${a('Motivo')}</label><input id="b-reason" name="reason" required maxlength="500"></div>
  <div class="form-actions"><button class="btn" type="submit">${a('Aplicar aos selecionados')}</button></div>
</form><p class="hint">${a('Marque os membros na lista. Contas da equipe só são alteradas por um super administrador; a própria conta nunca entra.')}</p>`,
          { icon: 'bolt', tag: 'SQUAD' },
        )
      : '';
    const body = `${hudHead(`${a('Administração')} // ${a('Membros')}`, a('Membros'), a('{n} encontrado(s).', { n: total }), 'ROSTER')}
${flash(req)}
<form class="toolbar" method="get" action="${BASE}/members">
  <div class="field grow"><label for="f-q">${a('Buscar')}</label><input id="f-q" name="q" value="${e(f.q)}" placeholder="${ips ? a('Nome, e-mail, ID ou IP') : a('Nome, e-mail ou ID')}" autocomplete="off"></div>
  <div class="field"><label for="f-status">${a('Status')}</label>${opt('status', f.status, [
    ['all', a('Todos')],
    ['active', a('Ativos')],
    ['suspended', a('Bloqueados')],
  ])}</div>
  <div class="field"><label for="f-plan">${a('Pagamento')}</label>${opt('plan', f.plan, [
    ['all', a('Todos')],
    ['paid', a('Pagos')],
    ['trial', a('No teste grátis')],
    ['free', a('Gratuitos')],
  ])}</div>
  <div class="field"><label for="f-verified">${a('E-mail')}</label>${opt('verified', f.verified, [
    ['all', a('Todos')],
    ['yes', a('Verificado')],
    ['no', a('Pendente')],
  ])}</div>
  <div class="field"><label for="f-mfa">MFA</label>${opt('mfa', f.mfa, [
    ['all', a('Todos')],
    ['yes', a('Ligada')],
    ['no', a('Desligada')],
  ])}</div>
  <div class="field"><label for="f-staff">${a('Equipe')}</label>${opt('staff', f.staff, [
    ['all', a('Todos')],
    ['yes', a('Só equipe')],
  ])}</div>
  <div class="field"><label for="f-locale">${a('Idioma')}</label>${opt('locale', f.locale, [
    ['all', a('Todos')],
    ...LOCALES.map((l): [string, string] => [l, e(LANGUAGE_NAMES[l])]),
  ])}</div>
  <div class="field"><label for="f-country">${a('País')}</label>${opt('country', f.country, [
    ['all', a('Todos')],
    ['none', a('Sem país')],
    ...countries.map((c): [string, string] => [
      c.country,
      e(countryName(c.country, currentLocale())),
    ]),
  ])}</div>
  <div class="field"><label for="f-sort">${a('Ordem')}</label>${opt('sort', f.sort, [
    ['new', a('Mais novos')],
    ['old', a('Mais antigos')],
    ['login', a('Último acesso')],
    ['name', a('Nome')],
  ])}</div>
  <button class="btn btn-ghost" type="submit">${a('Filtrar')}</button>
</form>
<div class="action-grid">
  ${can(s.roles, 'users_manage') ? `<a class="btn" href="${BASE}/members/new">${a('Criar membro')}</a>` : ''}
  <a class="btn btn-ghost" href="${BASE}/members.csv?${qs({ page: 1 })}">${a('Exportar CSV')}</a>
</div>
${bulk}
${hudCard(a('Membros'), table, { icon: 'users', tag: 'ROSTER' })}
<nav class="pager" aria-label="${a('Páginas')}"><span>${a('Página {n} de {total}', { n: f.page, total: pages })}</span><span>${f.page > 1 ? `<a href="${BASE}/members?${qs({ page: f.page - 1 })}">${a('← Anterior')}</a>` : ''} ${f.page < pages ? `<a href="${BASE}/members?${qs({ page: f.page + 1 })}">${a('Próxima →')}</a>` : ''}</span></nav>`;
    return page(reply, 200, 'members', a('Membros'), body);
  });

  app.get(`${BASE}/members.csv`, async (req, reply) => {
    const s = await guard(req, reply, 'users_view');
    if (!s) return reply;
    const parsed = filterSchema.safeParse(req.query ?? {});
    const f: Filters = parsed.success ? parsed.data : filterSchema.parse({});
    const ips = can(s.roles, 'users_ips');
    const { sql, params } = buildWhere(f, ips);
    const rows = await db.query<MemberRow>(
      `${MEMBER_SELECT} ${sql} order by ${ORDER[f.sort]} limit 50000`,
      params,
    );
    const apps = await memberApps(
      db,
      rows.map((r) => r.id),
    );
    await adminAudit(s, req, 'admin.member.export', 'csv', 'success', { rows: rows.length, ips });
    const header = [
      'gamepro_id',
      'nome',
      'email',
      'status',
      'email_verificado',
      'mfa',
      'pais',
      'cadastro',
      'ultimo_acesso',
      ...(ips ? ['ip_cadastro', 'ultimo_ip'] : []),
      'papeis',
      'pagamento',
      'acessos',
    ];
    const data = rows.map((r) => [
      r.public_id,
      r.display_name,
      r.email,
      r.status,
      r.verified ? 'sim' : 'nao',
      r.mfa ? 'sim' : 'nao',
      r.country ?? '',
      r.created_at ? new Date(r.created_at).toISOString() : '',
      r.last_login_at ? new Date(r.last_login_at).toISOString() : '',
      ...(ips ? [r.signup_ip ?? '', r.last_ip ?? ''] : []),
      r.roles ?? '',
      PLAN_CSV[r.plan],
      (apps.get(r.id) ?? []).map((x) => x.label).join(', '),
    ]);
    return reply
      .type('text/csv; charset=utf-8')
      .header('cache-control', 'no-store')
      .header(
        'content-disposition',
        `attachment; filename="gamepro-membros-${new Date().toISOString().slice(0, 10)}.csv"`,
      )
      .send(toCsv(header, data));
  });

  // ───────────────────────── Criar ─────────────────────────
  const createForm = (s: Session, msg = '', values: Record<string, string> = {}) =>
    `${hudHead(`${a('Administração')} // ${a('Membros')}`, a('Criar membro'), a('A pessoa recebe um convite para definir a própria senha. A equipe nunca define nem vê senhas.'), 'SPAWN')}
${msg}
${hudCard(
  a('Dados do membro'),
  `<form class="form-grid" method="post" action="${BASE}/members">
  ${hidden(s)}
  <div class="field"><label for="displayName">${a('Nome de exibição')}</label><input id="displayName" name="displayName" required maxlength="80" value="${e(values.displayName ?? '')}"></div>
  <div class="field"><label for="email">${a('E-mail')}</label><input id="email" name="email" type="email" required maxlength="254" value="${e(values.email ?? '')}"></div>
  <div class="field"><label for="locale">${a('Idioma da conta')}</label><select id="locale" name="locale">${LOCALES.map((l) => `<option value="${l}"${l === (values.locale ?? currentLocale()) ? ' selected' : ''}>${e(LANGUAGE_NAMES[l])}</option>`).join('')}</select></div>
  ${countryField(currentLocale(), values.country ?? null)}
  <label class="check wide"><input type="checkbox" name="invite" value="1" checked> ${a('Enviar convite por e-mail (link de 72 h para criar a senha)')}</label>
  <div class="form-actions"><button class="btn" type="submit">${a('Criar membro')}</button></div>
</form>`,
  { icon: 'userPlus' },
)}`;

  app.get(`${BASE}/members/new`, async (req, reply) => {
    const s = await guard(req, reply, 'users_manage');
    if (!s) return reply;
    return page(reply, 200, 'members', a('Criar membro'), createForm(s));
  });

  const createSchema = z.object({
    displayName: z.string().trim().min(1).max(80),
    email: z.email().max(254),
    locale: z.enum(LOCALES),
    country: z.string().optional(),
    invite: z.string().optional(),
  });

  app.post(
    `${BASE}/members`,
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'users_manage');
      if (!g) return reply;
      const parsed = createSchema.safeParse(g.body);
      const values = Object.fromEntries(
        Object.entries(g.body).filter(([k, v]) => k !== '_csrf' && typeof v === 'string'),
      ) as Record<string, string>;
      if (!parsed.success) {
        return page(
          reply,
          422,
          'members',
          a('Criar membro'),
          createForm(g.s, alertBox('error', a('Confira nome, e-mail e idioma.')), values),
        );
      }
      const d = parsed.data;
      const id = await createPasswordlessUser(db, {
        email: d.email,
        displayName: d.displayName,
        locale: d.locale,
        country: isCountry(d.country) ? d.country : undefined,
      });
      if (!id) {
        await adminAudit(g.s, req, 'admin.member.create', normalizeEmail(d.email), 'failure', {
          reason: 'email_in_use',
        });
        return page(
          reply,
          409,
          'members',
          a('Criar membro'),
          createForm(g.s, alertBox('error', a('Este e-mail já tem um GamePro ID.')), values),
        );
      }
      let invited = false;
      if (d.invite === '1') {
        const token = await issueToken(
          db,
          id,
          'password_reset',
          req.ip,
          undefined,
          ACCOUNT_SETUP_TTL_SECONDS,
        );
        if (token) {
          await enqueueEmail(db, opts.mail, {
            userId: id,
            to: d.email,
            template: 'account_invite',
            locale: d.locale,
            vars: {
              name: d.displayName,
              url: `${opts.issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(d.locale)}`,
            },
          });
          invited = true;
        }
      }
      await adminAudit(g.s, req, 'admin.member.create', id, 'success', { invited });
      const [u] = await db.query<{ public_id: string }>(
        'select public_id from users where id = $1',
        [id],
      );
      return back(reply, `${BASE}/members/${u?.public_id ?? ''}`, {
        ok: invited ? a('Membro criado e convite enviado.') : a('Membro criado (sem convite).'),
      });
    },
  );

  // ───────────────────────── Ficha ─────────────────────────
  async function target(req: FastifyRequest): Promise<UserRecord | undefined> {
    const pid = (req.params as { pid?: string }).pid ?? '';
    return findUserByPublicId(db, pid);
  }

  app.get(`${BASE}/members/:pid`, async (req, reply) => {
    const s = await guard(req, reply, 'users_view');
    if (!s) return reply;
    const u = await target(req);
    if (!u)
      return page(
        reply,
        404,
        'members',
        a('Membro'),
        `${hudHead(`${a('Administração')} // ${a('Membros')}`, a('Membro não encontrado'))}<a class="btn btn-ghost" href="${BASE}/members">${a('Voltar')}</a>`,
      );
    const ips = can(s.roles, 'users_ips');
    const manage = can(s.roles, 'users_manage');
    await adminAudit(s, req, 'admin.member.view', u.id, 'success', { ips });
    const [extra] = await db.query<{
      signup_ip: string | null;
      last_ip: string | null;
      last_login_at: string | null;
      blocked_at: string | null;
      block_reason: string | null;
      blocked_by: string | null;
      roles: string | null;
    }>(
      `select host(u.signup_ip) as signup_ip, host(u.last_ip) as last_ip, u.last_login_at, u.blocked_at, u.block_reason,
              (select p.display_name from user_profiles p where p.user_id = u.blocked_by) as blocked_by,
              (select string_agg(r.role, ', ' order by r.role) from admin_role_assignments r
                where r.user_id = u.id and r.revoked_at is null) as roles,
         ${MEMBER_PLAN_SQL} as plan
         from users u where u.id = $1`,
      [u.id],
    );
    const sessions = await db.query<{
      id: string;
      login: number | null;
      expires_at: string | null;
    }>(
      `select id, (payload->>'loginTs')::bigint as login, expires_at from oidc_payloads
        where model = 'Session' and payload->>'accountId' = $1 and (expires_at is null or expires_at > now())
        order by expires_at desc nulls last limit 20`,
      [u.id],
    );
    const apps = await db.query<{ client: string; name: string | null }>(
      `select distinct g.payload->>'clientId' as client,
              (select c.name from oauth_clients c where c.client_id = g.payload->>'clientId') as name
         from oidc_payloads g
        where g.model = 'Grant' and g.payload->>'accountId' = $1 and (g.expires_at is null or g.expires_at > now())`,
      [u.id],
    );
    const ents = await effectiveEntitlements(db, u.id);
    const products = await listAppAccess(db, u.id);
    const manageApps = can(s.roles, 'apps_access');
    const history = await db.query<{
      occurred_at: string;
      action: string;
      outcome: string;
      ip: string | null;
      user_agent: string | null;
    }>(
      `select occurred_at, action, outcome, host(ip) as ip, user_agent from audit_logs
        where actor_user_id = $1 and action like 'auth.%' order by occurred_at desc limit 15`,
      [u.id],
    );
    const staffLog = await db.query<{
      occurred_at: string;
      action: string;
      outcome: string;
      actor: string | null;
      metadata: Record<string, unknown>;
    }>(
      `select a.occurred_at, a.action, a.outcome, a.metadata,
              (select p.display_name from user_profiles p where p.user_id = a.actor_user_id) as actor
         from audit_logs a where a.target_type = 'user' and a.target_id = $1 and a.action like 'admin.member.%'
          and a.action <> 'admin.member.view'
        order by a.occurred_at desc limit 15`,
      [u.id],
    );
    const notes = await db.query<{ body: string; created_at: string; author: string | null }>(
      `select n.body, n.created_at, (select p.display_name from user_profiles p where p.user_id = n.author_id) as author
         from admin_user_notes n where n.user_id = $1 order by n.created_at desc limit 20`,
      [u.id],
    );
    const self = u.id === s.user.id;
    const protectedTarget = Boolean(extra?.roles) && !s.roles.includes('super_admin');
    const canAct = manage && !self && !protectedTarget;
    const adminTarget = (extra?.roles ?? '').split(', ').includes('super_admin');
    const act = (
      path: string,
      label: string,
      cls = 'btn btn-ghost',
      confirm?: string,
      extraFields = '',
    ) =>
      `<form method="post" action="${BASE}/members/${e(u.public_id)}/${path}"${confirm ? ` data-confirm="${e(confirm)}"` : ''}>${hidden(s)}${extraFields}<button class="${cls}" type="submit">${label}</button></form>`;
    const blocked = u.status === 'suspended';
    const ipRow = (label: string, ip: string | null | undefined) =>
      ips
        ? `<dt>${label}</dt><dd>${ip ? `<a class="ip" href="${BASE}/members?q=${encodeURIComponent(ip)}">${e(ip)}</a>` : '—'}</dd>`
        : '';
    const body = `${hudHead(`${a('Administração')} // ${a('Ficha do membro')}`, u.display_name, `${e(u.email)} · ID <code class="gp-id">${e(u.public_id)}</code>`, blocked ? 'BLOCKED' : 'ACTIVE')}
${flash(req)}
${
  blocked
    ? alertBox(
        'error',
        extra?.blocked_by
          ? a('Conta bloqueada em {date} por {who}. Motivo: {reason}', {
              date: dt(extra.blocked_at),
              who: extra.blocked_by,
              reason: extra.block_reason ?? '—',
            })
          : a('Conta bloqueada em {date}. Motivo: {reason}', {
              date: dt(extra?.blocked_at),
              reason: extra?.block_reason ?? '—',
            }),
      )
    : ''
}
${self ? alertBox('info', a('Esta é a sua conta: ações administrativas sobre ela ficam desativadas.')) : ''}
${protectedTarget ? alertBox('info', a('Membro da equipe: só um super administrador pode agir sobre esta conta.')) : ''}
${adminTarget ? alertBox('info', a('Conta de administrador: acesso eterno e protegido, sem prazo nem pagamento. Não pode ser bloqueada nem excluída, e o e-mail não é alterado.')) : ''}
${statTiles([
  { icon: 'target', label: a('Status'), value: statusBadge(u.status), tone: blocked ? 't' : 'ok' },
  {
    icon: 'mail',
    label: a('E-mail'),
    value: u.email_verified
      ? `<span class="badge badge-ok">${a('Verificado')}</span>`
      : `<span class="badge badge-warn">${a('Pendente')}</span>`,
  },
  {
    icon: 'shield',
    label: 'MFA',
    value: u.mfa_email_enabled
      ? `<span class="badge badge-ok">${a('Ligada')}</span>`
      : `<span class="badge badge-warn">${a('Desligada')}</span>`,
  },
  { icon: 'clock', label: a('Último acesso'), value: e(dt(extra?.last_login_at)), tone: 'ct' },
])}
${hudCard(
  a('Perfil e rastro de acesso'),
  `<div class="pc-top">${hexAvatar(u.display_name)}<div class="pc-id"><strong class="pc-name">${e(u.display_name)}</strong><span class="pc-meta">${flagName(u.country)}</span></div></div>
<dl class="kv">
  <dt>${a('Identificador')}</dt><dd><code class="gp-id">${e(u.public_id)}</code> <span class="hint mono">${e(u.id)}</span></dd>
  <dt>${a('E-mail')}</dt><dd>${e(u.email)}</dd>
  <dt>${a('Idioma')}</dt><dd>${e(LANGUAGE_NAMES[u.preferred_locale])}</dd>
  <dt>${a('País')}</dt><dd>${u.country ? e(countryName(u.country, currentLocale())) : '—'}</dd>
  <dt>${a('Cadastro')}</dt><dd>${dt(u.created_at)}</dd>
  ${ipRow(a('IP do cadastro'), extra?.signup_ip)}
  <dt>${a('Último acesso')}</dt><dd>${dt(extra?.last_login_at)}</dd>
  ${ipRow(a('Último IP'), extra?.last_ip)}
  <dt>${a('Funções')}</dt><dd>${extra?.roles ? e(extra.roles) : `<span class="hint">${a('nenhuma')}</span>`}</dd>
</dl>`,
  { icon: 'id', tag: 'PLAYER' },
)}
${
  manage
    ? hudCard(
        a('Ações'),
        canAct
          ? `<div class="action-grid">
  ${
    adminTarget
      ? ''
      : blocked
        ? act('unblock', a('Desbloquear conta'), 'btn')
        : `<form class="block-form" method="post" action="${BASE}/members/${e(u.public_id)}/block" data-confirm="${e(a('Bloquear {name}? A pessoa perde o acesso na hora.', { name: u.display_name }))}">${hidden(s)}<div class="field"><label for="reason">${a('Motivo do bloqueio')}</label><textarea id="reason" name="reason" required maxlength="500" placeholder="${a('Ex.: chargeback, abuso, pedido do titular')}"></textarea></div><button class="btn btn-danger" type="submit">${a('Bloquear conta')}</button></form>`
  }
  ${act('revoke-sessions', a('Encerrar sessões ({n})', { n: sessions.length }), 'btn btn-ghost', a('Encerrar todas as sessões e tokens deste membro?'))}
  ${act('send-reset', a('Enviar redefinição de senha'))}
  ${u.email_verified ? '' : act('resend-verification', a('Reenviar verificação de e-mail'))}
  ${u.email_verified ? '' : act('verify-email', a('Marcar e-mail como verificado'), 'btn btn-ghost', a('Confirmar que o e-mail pertence a esta pessoa?'))}
  ${u.mfa_email_enabled ? act('disable-mfa', a('Desligar MFA (perdeu o e-mail)'), 'btn btn-danger', a('Desligar a verificação em duas etapas? Só faça isso após confirmar a identidade.')) : ''}
</div>`
          : `<p class="hint">${a('Sem ações disponíveis para esta conta.')}</p>`,
        { icon: 'bolt', tag: 'UTILITY' },
      )
    : ''
}
${
  manage && canAct
    ? hudCard(
        a('Editar perfil'),
        `<form class="form-grid" method="post" action="${BASE}/members/${e(u.public_id)}/update">${hidden(s)}
  <div class="field"><label for="displayName">${a('Nome de exibição')}</label><input id="displayName" name="displayName" required maxlength="80" value="${e(u.display_name)}"></div>
  <div class="field"><label for="locale">${a('Idioma')}</label><select id="locale" name="locale">${LOCALES.map((l) => `<option value="${l}"${l === u.preferred_locale ? ' selected' : ''}>${e(LANGUAGE_NAMES[l])}</option>`).join('')}</select></div>
  ${countryField(currentLocale(), u.country)}
  <div class="form-actions"><button class="btn btn-ghost" type="submit">${a('Salvar perfil')}</button></div></form>`,
        { icon: 'note' },
      )
    : ''
}
${hudCard(
  a('Sessões ativas ({n})', { n: sessions.length }),
  sessions.length
    ? `<ul class="timeline">${sessions.map((x) => `<li><time>${x.login ? dt(new Date(Number(x.login) * 1000).toISOString()) : '—'}</time><span>${a('Sessão SSO')}</span><span class="hint">${a('expira {date}', { date: dt(x.expires_at) })}</span></li>`).join('')}</ul>`
    : `<p class="hint">${a('Nenhuma sessão ativa.')}</p>`,
  { icon: 'power', tag: 'LIVE' },
)}
${hudCard(
  a('Apps conectados e acessos'),
  `${apps.length ? `<ul class="chips">${apps.map((x) => `<li class="chip">${e(x.name ?? x.client)}</li>`).join('')}</ul>` : `<p class="hint">${a('Nenhum app conectado.')}</p>`}
  ${ents.length ? `<ul class="chips">${ents.map((x) => `<li class="chip">${e(x.app)} · ${e(x.entitlement)}</li>`).join('')}</ul>` : `<p class="hint">${a('Sem acessos pagos.')}</p>`}`,
  { icon: 'link', tag: 'LOADOUT' },
)}
${hudCard(
  a('Acesso aos produtos'),
  `<p class="hint">${a('Entrar num produto exige: produto ligado, exceção individual ou regra padrão. Plano pago é outra camada.')}</p>
  <div class="access-list">${products
    .map(
      (p) => `<div class="access-row">
  <div class="access-name"><span class="access-title"><strong>${e(p.name)}</strong>${p.allowed ? `<span class="badge badge-ok">${a('Liberado')}</span>` : `<span class="badge badge-warn">${a('Sem acesso')}</span>`}</span><span class="hint">${e(
    p.source === 'global_disabled'
      ? a('produto desligado para todos')
      : p.source === 'admin'
        ? a('conta admin: acesso permanente')
        : p.source === 'override'
          ? a('exceção individual: {reason}', { reason: p.override_reason ?? '' })
          : p.launch_status === 'reserved'
            ? a('regra padrão (produto reservado)')
            : a('regra padrão'),
  )}</span></div>${
    manageApps && canAct
      ? `<form class="access-form" method="post" action="${BASE}/members/${e(u.public_id)}/app-access">${hidden(s)}<input type="hidden" name="app" value="${e(p.app_key)}">
  <select name="choice" aria-label="${e(a('Acesso'))}"><option value="default"${p.override_allowed === null ? ' selected' : ''}>${a('Regra padrão')}</option><option value="allow"${p.override_allowed === true ? ' selected' : ''}>${a('Liberar')}</option><option value="deny"${p.override_allowed === false ? ' selected' : ''}>${a('Bloquear')}</option></select>
  <input name="reason" required maxlength="500" placeholder="${e(a('Motivo'))}" aria-label="${e(a('Motivo'))}">
  <button class="btn btn-ghost" type="submit">${a('Salvar')}</button></form>`
      : ''
  }</div>`,
    )
    .join('')}</div>`,
  { icon: 'link', tag: 'ACCESS' },
)}
${hudCard(
  a('Histórico de acesso'),
  history.length
    ? `<ul class="timeline">${history.map((h) => `<li class="${h.outcome === 'success' ? '' : 'fail'}"><time>${dt(h.occurred_at)}</time><span>${e(actionLabel(h.action))} · ${h.outcome === 'success' ? 'ok' : h.outcome === 'denied' ? a('negado') : a('falha')}</span><span class="${ips ? 'ip' : 'hint'}">${ips && h.ip ? e(h.ip) : ''}</span></li>`).join('')}</ul>`
    : `<p class="hint">${a('Sem registros.')}</p>`,
  { icon: 'clock', tag: 'DEMO' },
)}
${hudCard(
  a('Notas internas'),
  `<form method="post" action="${BASE}/members/${e(u.public_id)}/note">${hidden(s)}<div class="field"><label for="note">${a('Nova nota (só a equipe vê)')}</label><textarea id="note" name="note" required maxlength="2000"></textarea></div><button class="btn btn-ghost" type="submit">${a('Adicionar nota')}</button></form>
  ${notes.length ? `<ul class="timeline">${notes.map((n) => `<li><time>${dt(n.created_at)}</time><span>${e(n.body)}</span><span class="hint">${e(n.author ?? '')}</span></li>`).join('')}</ul>` : ''}`,
  { icon: 'note', tag: 'COMMS' },
)}
${hudCard(
  a('Ações da equipe nesta conta'),
  staffLog.length
    ? `<ul class="timeline">${staffLog.map((x) => `<li class="${x.outcome === 'success' ? '' : 'fail'}"><time>${dt(x.occurred_at)}</time><span>${e(actionLabel(x.action))}${typeof x.metadata.reason === 'string' ? ` · ${e(x.metadata.reason)}` : ''}</span><span class="hint">${e(x.actor ?? '')}</span></li>`).join('')}</ul>`
    : `<p class="hint">${a('Nenhuma ação registrada.')}</p>`,
  { icon: 'shield', tag: 'AUDIT' },
)}
<a class="btn btn-ghost" href="${BASE}/members">${a('← Voltar para a lista')}</a>`;
    return page(reply, 200, 'members', u.display_name, body);
  });

  // ───────────────────────── Produtos (regra global) ─────────────────────────
  app.get(`${BASE}/products`, async (req, reply) => {
    const s = await guard(req, reply, 'apps_global');
    if (!s) return reply;
    const rows = await db.query<{
      app_key: string;
      name: string;
      launch_status: LaunchStatus;
      default_access: boolean;
      pricing: PaymentMode;
      overrides: number;
    }>(
      `select a.app_key, a.name, a.launch_status, a.default_access, a.pricing,
              (select count(*)::int from user_app_access o where o.app_key = a.app_key) as overrides
         from billing_applications a order by a.sort_order, a.app_key`,
    );
    const history = await db.query<{
      app_key: string;
      previous: Record<string, unknown>;
      next: Record<string, unknown>;
      reason: string;
      occurred_at: string;
      actor: string | null;
    }>(
      `select h.app_key, h.previous, h.next, h.reason, h.occurred_at,
              (select p.display_name from user_profiles p where p.user_id = h.actor_id) as actor
         from application_settings_history h order by h.occurred_at desc limit 30`,
    );
    const mode = await getPaymentMode(db, { fresh: true });
    const priceLabel = (v: PaymentMode) => (v === 'free' ? a('Grátis') : a('Pago (Passe GamePro)'));
    const statusLabel = (st: LaunchStatus) =>
      st === 'enabled' ? a('Ligado') : st === 'reserved' ? a('Reservado') : a('Desligado');
    const body = `${hudHead(`${a('Administração')} // ${a('Produtos')}`, a('Acesso aos produtos'))}${flash(req)}
<p class="hint">${a('Ligado + acesso padrão: toda conta ativa entra. Reservado: só quem tiver exceção individual. Desligado: ninguém entra.')}</p>
<p class="hint">${a('Grátis: quem chega por este produto cria a conta na hora e entra sem o Passe. Pago: só entra quem tem o Passe GamePro.')}</p>
${mode === 'free' ? alertBox('info', a('O Pagamento Global está desligado: todos os produtos estão grátis até ele ser ligado.')) : ''}
${rows
  .map((r) =>
    hudCard(
      `${e(r.name)} · ${statusLabel(r.launch_status)} · ${priceLabel(r.pricing)}`,
      `<p class="hint">${a('Exceções individuais: {n}', { n: r.overrides })}</p>
<form class="form-grid" method="post" action="${BASE}/products/${e(r.app_key)}">${hidden(s)}
  <div class="field"><label for="st-${e(r.app_key)}">${a('Estado')}</label><select id="st-${e(r.app_key)}" name="status">${(['enabled', 'reserved', 'disabled'] as const).map((st) => `<option value="${st}"${st === r.launch_status ? ' selected' : ''}>${statusLabel(st)}</option>`).join('')}</select></div>
  <div class="field"><label for="df-${e(r.app_key)}">${a('Acesso padrão para novas e atuais contas')}</label><select id="df-${e(r.app_key)}" name="default"><option value="yes"${r.default_access ? ' selected' : ''}>${a('Sim')}</option><option value="no"${r.default_access ? '' : ' selected'}>${a('Não')}</option></select></div>
  <div class="field"><label for="pr-${e(r.app_key)}">${a('Cadastro e acesso')}</label><select id="pr-${e(r.app_key)}" name="pricing">${(['free', 'paid'] as const).map((v) => `<option value="${v}"${v === r.pricing ? ' selected' : ''}>${priceLabel(v)}</option>`).join('')}</select></div>
  <div class="field"><label for="rs-${e(r.app_key)}">${a('Motivo')}</label><input id="rs-${e(r.app_key)}" name="reason" required maxlength="500"></div>
  <div class="form-actions"><button class="btn btn-ghost" type="submit">${a('Salvar regra')}</button></div></form>`,
      { icon: 'layers' },
    ),
  )
  .join('')}
${hudCard(
  a('Histórico das regras'),
  history.length
    ? `<ul class="timeline">${history.map((h) => `<li><time>${dt(h.occurred_at)}</time><span>${e(h.app_key)} · ${e(JSON.stringify(h.previous))} → ${e(JSON.stringify(h.next))} · ${e(h.reason)}</span><span class="hint">${e(h.actor ?? '')}</span></li>`).join('')}</ul>`
    : `<p class="hint">${a('Sem registros.')}</p>`,
  { icon: 'shield', tag: 'AUDIT' },
)}`;
    await adminAudit(s, req, 'admin.products.view', 'products', 'success');
    return page(reply, 200, 'products', a('Produtos'), body);
  });

  const ruleSchema = z.object({
    status: z.enum(['enabled', 'reserved', 'disabled']),
    default: z.enum(['yes', 'no']),
    pricing: z.enum(['free', 'paid']).optional(),
    reason: z.string().trim().min(1).max(500),
  });
  app.post(
    `${BASE}/products/:app`,
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'apps_global');
      if (!g) return reply;
      const appKey = String((req.params as { app?: unknown }).app ?? '');
      const parsed = ruleSchema.safeParse(g.body);
      if (!parsed.success)
        return back(reply, `${BASE}/products`, { err: a('Escolha o estado e informe o motivo.') });
      try {
        const r = await setProductRule(db, {
          appKey,
          launchStatus: parsed.data.status,
          defaultAccess: parsed.data.default === 'yes',
          pricing: parsed.data.pricing,
          reason: parsed.data.reason,
          actorId: g.s.user.id,
        });
        if (!r.changed) return back(reply, `${BASE}/products`, { err: a('Nada mudou.') });
      } catch {
        return back(reply, `${BASE}/products`, { err: a('Produto desconhecido.') });
      }
      await audit(db, {
        actorUserId: g.s.user.id,
        actorType: 'admin',
        action: 'admin.products.rule',
        targetType: 'application',
        targetId: appKey,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { ...parsed.data },
      });
      return back(reply, `${BASE}/products`, { ok: a('Regra do produto atualizada.') });
    },
  );

  // ───────────────────────── Apps OAuth (clients OIDC dos produtos) ─────────────────────────
  interface ClientRow {
    client_id: string;
    application_key: string;
    name: string;
    client_type: string;
    first_party: boolean;
    redirect_uris: string[];
    post_logout_redirect_uris: string[];
    backchannel_logout_uri: string | null;
    events_uri: string | null;
    initiate_login_uri: string | null;
    allowed_scopes: string[];
    status: string;
  }
  const secretBox = (clientId: string, secret: string) =>
    hudCard(
      a('Segredo do client {id}', { id: clientId }),
      `<p class="hint">${a('Copie agora: ele não será mostrado de novo. Cole só no painel do produto (ex.: Supabase → Custom Providers). Nunca envie por chat ou e-mail.')}</p>
<pre class="secret-once" data-copy>${e(secret)}</pre>
<p><a class="btn btn-ghost" href="${BASE}/clients">${a('Voltar')}</a></p>`,
      { icon: 'shield', tag: 'ONCE' },
    );

  app.get(`${BASE}/clients`, async (req, reply) => {
    const s = await guard(req, reply, 'clients_manage');
    if (!s) return reply;
    const rows = await db.query<ClientRow>(
      `select client_id, application_key, name, client_type, first_party, redirect_uris,
              post_logout_redirect_uris, backchannel_logout_uri, events_uri, initiate_login_uri, allowed_scopes, status
         from oauth_clients order by status, application_key, client_id`,
    );
    const apps = await db.query<{ app_key: string; name: string }>(
      'select app_key, name from billing_applications order by sort_order, app_key',
    );
    const list = rows.length
      ? `<div class="table-wrap"><table class="data"><thead><tr><th>${a('Client')}</th><th>${a('Produto')}</th><th>${a('Tipo')}</th><th>${a('Redirecionamentos')}</th><th>${a('Status')}</th><th></th></tr></thead><tbody>${rows
          .map(
            (
              c,
            ) => `<tr><td><strong>${e(c.name)}</strong><br><code>${e(c.client_id)}</code></td><td>${e(c.application_key)}</td><td>${e(c.client_type)}</td>
<td class="when">${c.redirect_uris.map((u) => e(u)).join('<br>')}${c.backchannel_logout_uri ? `<br><span class="hint">${a('Logout:')} ${e(c.backchannel_logout_uri)}</span>` : ''}${c.events_uri ? `<br><span class="hint">${a('Eventos:')} ${e(c.events_uri)}</span>` : ''}${c.initiate_login_uri ? `<br><span class="hint">${a('Voltar para:')} ${e(c.initiate_login_uri)}</span>` : ''}</td>
<td>${c.status === 'active' ? `<span class="badge badge-ok">${a('Ativo')}</span>` : `<span class="badge badge-warn">${a('Desativado')}</span>`}</td>
<td><form method="post" action="${BASE}/clients/${e(c.client_id)}/status">${hidden(s)}<input type="hidden" name="status" value="${c.status === 'active' ? 'disabled' : 'active'}"><button class="btn btn-ghost" type="submit">${c.status === 'active' ? a('Desativar') : a('Ativar')}</button></form>
${
  c.client_id === 'gamepro-account'
    ? ''
    : `<details class="client-edit"><summary>${a('Editar saída')}</summary><form class="form-grid" method="post" action="${BASE}/clients/${e(c.client_id)}/logout">${hidden(s)}
<div class="field grow"><label for="post-${e(c.client_id)}">${a('Depois de sair (um por linha)')}</label><textarea id="post-${e(c.client_id)}" name="postLogoutRedirectUris" rows="2">${c.post_logout_redirect_uris.map((u) => e(u)).join('\n')}</textarea></div>
<div class="field grow"><label for="bc-${e(c.client_id)}">${a('Back-channel logout (https)')}</label><input id="bc-${e(c.client_id)}" name="backchannelLogoutUri" type="url" value="${e(c.backchannel_logout_uri ?? '')}"></div>
<div class="field grow"><label for="ev-${e(c.client_id)}">${a('Eventos de conta (https)')}</label><input id="ev-${e(c.client_id)}" name="eventsUri" type="url" value="${e(c.events_uri ?? '')}"></div>
<div class="field grow"><label for="il-${e(c.client_id)}">${a('Início do login na plataforma (https)')}</label><input id="il-${e(c.client_id)}" name="initiateLoginUri" type="url" value="${e(c.initiate_login_uri ?? '')}"></div>
<div class="form-actions"><button class="btn" type="submit">${a('Salvar')}</button></div></form></details>`
}
${c.client_type === 'confidential' ? `<form method="post" action="${BASE}/clients/${e(c.client_id)}/rotate" data-confirm="${e(a('Gerar um segredo novo? O antigo para de funcionar na hora.'))}">${hidden(s)}<button class="btn btn-ghost" type="submit">${a('Novo segredo')}</button></form>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : `<p class="empty-state">${a('Nenhum client.')}</p>`;
    const form = `<form class="form-grid" method="post" action="${BASE}/clients">${hidden(s)}
  <div class="field"><label for="c-id">${a('Client ID')}</label><input id="c-id" name="clientId" required pattern="[a-z0-9][a-z0-9_-]{2,63}" placeholder="academy"></div>
  <div class="field"><label for="c-name">${a('Nome')}</label><input id="c-name" name="name" required maxlength="80"></div>
  <div class="field"><label for="c-app">${a('Produto')}</label><select id="c-app" name="applicationKey">${apps.map((x) => `<option value="${e(x.app_key)}">${e(x.name)}</option>`).join('')}</select></div>
  <div class="field"><label for="c-type">${a('Tipo')}</label><select id="c-type" name="type"><option value="confidential">${a('Confidencial (servidor, com segredo)')}</option><option value="public">${a('Público (PKCE, sem segredo)')}</option></select></div>
  <div class="field grow"><label for="c-red">${a('Redirecionamentos (um por linha, https exato)')}</label><textarea id="c-red" name="redirectUris" required rows="2"></textarea></div>
  <div class="field grow"><label for="c-post">${a('Depois de sair (um por linha)')}</label><textarea id="c-post" name="postLogoutRedirectUris" rows="2"></textarea></div>
  <div class="field grow"><label for="c-bc">${a('Back-channel logout (https)')}</label><input id="c-bc" name="backchannelLogoutUri" type="url"></div>
  <div class="form-actions"><button class="btn" type="submit">${a('Criar client')}</button></div></form>`;
    const body = `${hudHead(`${a('Administração')} // ${a('Apps OAuth')}`, a('Apps OAuth'))}${flash(req)}
<p class="hint">${a('Cada produto entra no GamePro ID com o próprio client. Redirecionamento exato, sem curinga; segredo mostrado uma única vez.')}</p>
${hudCard(a('Clients'), list, { icon: 'link', tag: 'OIDC' })}
${hudCard(a('Novo client'), form, { icon: 'bolt' })}`;
    await adminAudit(s, req, 'admin.clients.view', 'clients', 'success');
    return page(reply, 200, 'clients', a('Apps OAuth'), body);
  });

  const lines = (v: unknown) =>
    String(v ?? '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);

  app.post(
    `${BASE}/clients`,
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'clients_manage');
      if (!g) return reply;
      const b = g.body;
      const input = {
        clientId: String(b.clientId ?? '').trim(),
        applicationKey: String(b.applicationKey ?? ''),
        name: String(b.name ?? '').trim(),
        type: b.type === 'public' ? ('public' as const) : ('confidential' as const),
        redirectUris: lines(b.redirectUris),
        postLogoutRedirectUris: lines(b.postLogoutRedirectUris),
        ...(String(b.backchannelLogoutUri ?? '').trim()
          ? { backchannelLogoutUri: String(b.backchannelLogoutUri).trim() }
          : {}),
        scopes: ['openid', 'profile', 'email', 'offline_access'] as (
          'openid' | 'profile' | 'email' | 'offline_access'
        )[],
      };
      if (!newClientSchema(false).safeParse(input).success) {
        return back(reply, `${BASE}/clients`, {
          err: a('Dados inválidos: confira o ID, o produto e os endereços https.'),
        });
      }
      const [dup] = await db.query('select 1 from oauth_clients where client_id = $1', [
        input.clientId,
      ]);
      if (dup)
        return back(reply, `${BASE}/clients`, { err: a('Já existe um client com esse ID.') });
      const r = await createClient(db, opts.box, input, { allowLoopback: false });
      await audit(db, {
        actorUserId: g.s.user.id,
        actorType: 'admin',
        action: 'admin.clients.create',
        targetType: 'oauth_client',
        targetId: r.clientId,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: {
          application_key: input.applicationKey,
          type: input.type,
          redirect_uris: input.redirectUris,
          backchannel: input.backchannelLogoutUri ?? null,
        },
      });
      if (!r.clientSecret) return back(reply, `${BASE}/clients`, { ok: a('Client criado.') });
      reply.header('cache-control', 'no-store');
      return page(reply, 200, 'clients', a('Apps OAuth'), secretBox(r.clientId, r.clientSecret));
    },
  );

  app.post(
    `${BASE}/clients/:id/rotate`,
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'clients_manage');
      if (!g) return reply;
      const id = String((req.params as { id?: unknown }).id ?? '');
      const secret = await rotateClientSecret(db, opts.box, id);
      if (!secret) return back(reply, `${BASE}/clients`, { err: a('Client não encontrado.') });
      await audit(db, {
        actorUserId: g.s.user.id,
        actorType: 'admin',
        action: 'admin.clients.rotate_secret',
        targetType: 'oauth_client',
        targetId: id,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });
      reply.header('cache-control', 'no-store');
      return page(reply, 200, 'clients', a('Apps OAuth'), secretBox(id, secret));
    },
  );

  app.post(
    `${BASE}/clients/:id/logout`,
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'clients_manage');
      if (!g) return reply;
      const id = String((req.params as { id?: unknown }).id ?? '');
      const post = lines(g.body.postLogoutRedirectUris);
      const bc = String(g.body.backchannelLogoutUri ?? '').trim();
      const ev = String(g.body.eventsUri ?? '').trim();
      const il = String(g.body.initiateLoginUri ?? '').trim();
      if (
        !post.every((u) => redirectUriAllowed(u, false)) ||
        (bc && !redirectUriAllowed(bc, false)) ||
        (ev && !redirectUriAllowed(ev, false)) ||
        (il && !redirectUriAllowed(il, false))
      ) {
        return back(reply, `${BASE}/clients`, {
          err: a('Dados inválidos: confira o ID, o produto e os endereços https.'),
        });
      }
      const rows = await db.query(
        `update oauth_clients set post_logout_redirect_uris = $2, backchannel_logout_uri = $3,
                events_uri = $4, initiate_login_uri = $5, updated_at = now()
          where client_id = $1 and client_id <> 'gamepro-account' returning client_id`,
        [id, post, bc || null, ev || null, il || null],
      );
      if (!rows.length) return back(reply, `${BASE}/clients`, { err: a('Client não encontrado.') });
      await audit(db, {
        actorUserId: g.s.user.id,
        actorType: 'admin',
        action: 'admin.clients.logout_uris',
        targetType: 'oauth_client',
        targetId: id,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: {
          post_logout_redirect_uris: post,
          backchannel: bc || null,
          events: ev || null,
          initiate_login: il || null,
        },
      });
      return back(reply, `${BASE}/clients`, { ok: a('Client atualizado.') });
    },
  );

  app.post(
    `${BASE}/clients/:id/status`,
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const g = await guardPost(req, reply, 'clients_manage');
      if (!g) return reply;
      const id = String((req.params as { id?: unknown }).id ?? '');
      const status = g.body.status === 'active' ? 'active' : 'disabled';
      const rows = await db.query(
        `update oauth_clients set status = $2, updated_at = now() where client_id = $1 and client_id <> 'gamepro-account' returning client_id`,
        [id, status],
      );
      if (!rows.length) return back(reply, `${BASE}/clients`, { err: a('Client não encontrado.') });
      await audit(db, {
        actorUserId: g.s.user.id,
        actorType: 'admin',
        action: 'admin.clients.status',
        targetType: 'oauth_client',
        targetId: id,
        outcome: 'success',
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        metadata: { status },
      });
      return back(reply, `${BASE}/clients`, { ok: a('Client atualizado.') });
    },
  );

  // ───────────────────────── Ações ─────────────────────────
  type Handler = (ctx: {
    s: Session;
    u: UserRecord;
    body: Record<string, unknown>;
    req: FastifyRequest;
  }) => Promise<{ ok?: string; err?: string }>;

  /** Ações que nunca valem para a conta admin (acesso eterno protegido). */
  const ADMIN_LOCKED_ACTIONS = new Set(['block', 'app-access']);

  function action(path: string, perm: Permission, handler: Handler, allowSelfAndStaff = false) {
    app.post(
      `${BASE}/members/:pid/${path}`,
      { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (req, reply) => {
        const g = await guardPost(req, reply, perm);
        if (!g) return reply;
        const u = await target(req);
        if (!u) return back(reply, `${BASE}/members`, { err: a('Membro não encontrado.') });
        const roles = await rolesOf(db, u.id);
        if (!allowSelfAndStaff) {
          if (u.id === g.s.user.id) {
            await adminAudit(g.s, req, `admin.member.${path}`, u.id, 'denied', { reason: 'self' });
            return back(reply, `${BASE}/members/${u.public_id}`, {
              err: a('Você não pode fazer isso na própria conta.'),
            });
          }
          if (roles.length && !g.s.roles.includes('super_admin')) {
            await adminAudit(g.s, req, `admin.member.${path}`, u.id, 'denied', {
              reason: 'staff_target',
            });
            return back(reply, `${BASE}/members/${u.public_id}`, {
              err: a('Só um super administrador pode agir sobre membros da equipe.'),
            });
          }
        }
        // Conta admin (super_admin): acesso eterno e protegido — ninguém bloqueia nem tira acesso dela.
        if (ADMIN_LOCKED_ACTIONS.has(path) && roles.includes('super_admin')) {
          await adminAudit(g.s, req, `admin.member.${path}`, u.id, 'denied', {
            reason: 'admin_protected',
          });
          return back(reply, `${BASE}/members/${u.public_id}`, {
            err: a('Conta de administrador: protegida, não pode ser bloqueada nem perder acesso.'),
          });
        }
        const result = await handler({ s: g.s, u, body: g.body, req });
        return back(reply, `${BASE}/members/${u.public_id}`, result);
      },
    );
  }

  /** Encerra sessão central, grants e tokens e avisa os produtos por back-channel logout. */
  async function revokeAll(userId: string): Promise<number> {
    return (await globalLogout(provider, db, userId)).revoked;
  }

  action('block', 'users_manage', async ({ s, u, body, req }) => {
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (!reason) return { err: a('Informe o motivo do bloqueio.') };
    if (u.status === 'suspended') return { err: a('A conta já está bloqueada.') };
    await db.query(
      `update users set status = 'suspended', blocked_at = now(), blocked_by = $2, block_reason = $3, updated_at = now()
        where id = $1 and status = 'active'`,
      [u.id, s.user.id, reason],
    );
    // Bloquear sem encerrar sessões deixaria tokens vivos até expirarem.
    const revoked = await revokeAll(u.id);
    await adminAudit(s, req, 'admin.member.block', u.id, 'success', { reason, revoked });
    return { ok: a('Conta bloqueada e {n} sessão(ões)/token(s) encerrados.', { n: revoked }) };
  });

  action('unblock', 'users_manage', async ({ s, u, req }) => {
    if (u.status !== 'suspended') return { err: a('A conta não está bloqueada.') };
    await db.query(
      `update users set status = 'active', blocked_at = null, blocked_by = null, block_reason = null, updated_at = now()
        where id = $1 and status = 'suspended'`,
      [u.id],
    );
    await adminAudit(s, req, 'admin.member.unblock', u.id, 'success');
    return { ok: a('Conta desbloqueada.') };
  });

  action('revoke-sessions', 'users_manage', async ({ s, u, req }) => {
    const revoked = await revokeAll(u.id);
    await adminAudit(s, req, 'admin.member.revoke-sessions', u.id, 'success', { revoked });
    return { ok: a('{n} sessão(ões)/token(s) encerrados.', { n: revoked }) };
  });

  action('send-reset', 'users_manage', async ({ s, u, req }) => {
    if (u.status !== 'active') return { err: a('Conta bloqueada: desbloqueie antes.') };
    const token = await issueToken(db, u.id, 'password_reset', req.ip);
    if (!token) return { err: a('Limite de envios por hora atingido.') };
    await enqueueEmail(db, opts.mail, {
      userId: u.id,
      to: u.email,
      template: 'password_reset',
      locale: u.preferred_locale,
      vars: {
        url: `${opts.issuer}/account/password/reset?token=${token}&lang=${encodeURIComponent(u.preferred_locale)}`,
      },
    });
    await adminAudit(s, req, 'admin.member.send-reset', u.id, 'success');
    return { ok: a('E-mail de redefinição enviado.') };
  });

  action('resend-verification', 'users_manage', async ({ s, u, req }) => {
    if (u.email_verified) return { err: a('E-mail já verificado.') };
    await sendVerificationEmail(
      db,
      opts.mail,
      opts.issuer,
      { id: u.id, email: u.email, displayName: u.display_name, locale: u.preferred_locale },
      req.ip,
    );
    await adminAudit(s, req, 'admin.member.resend-verification', u.id, 'success');
    return { ok: a('E-mail de verificação reenviado.') };
  });

  action('verify-email', 'users_manage', async ({ s, u, req }) => {
    await db.query(
      'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
      [u.id],
    );
    await adminAudit(s, req, 'admin.member.verify-email', u.id, 'success');
    return { ok: a('E-mail marcado como verificado.') };
  });

  action('disable-mfa', 'users_manage', async ({ s, u, req }) => {
    if (!u.mfa_email_enabled) return { err: a('A MFA já está desligada.') };
    await db.query('update users set mfa_email_enabled = false, updated_at = now() where id = $1', [
      u.id,
    ]);
    await enqueueEmail(db, opts.mail, {
      userId: u.id,
      to: u.email,
      template: 'mfa_disabled',
      locale: u.preferred_locale,
      vars: {
        name: u.display_name,
        issuer: opts.issuer,
        date: new Date().toLocaleString(u.preferred_locale),
      },
    });
    await adminAudit(s, req, 'admin.member.disable-mfa', u.id, 'success');
    return { ok: a('MFA desligada; a pessoa foi avisada por e-mail.') };
  });

  const updateSchema = z.object({
    displayName: z.string().trim().min(1).max(80),
    locale: z.enum(LOCALES),
    country: z.string().optional(),
  });
  action('update', 'users_manage', async ({ s, u, body, req }) => {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return { err: a('Confira nome e idioma.') };
    const country =
      parsed.data.country === ''
        ? null
        : isCountry(parsed.data.country)
          ? parsed.data.country
          : u.country;
    await db.query(
      'update user_profiles set display_name = $2, preferred_locale = $3, country = $4 where user_id = $1',
      [u.id, parsed.data.displayName, parsed.data.locale, country],
    );
    await adminAudit(s, req, 'admin.member.update', u.id, 'success', {
      changed: [
        ...(parsed.data.displayName !== u.display_name ? ['display_name'] : []),
        ...(parsed.data.locale !== u.preferred_locale ? ['locale'] : []),
        ...(country !== u.country ? ['country'] : []),
      ],
    });
    return { ok: a('Perfil atualizado.') };
  });

  const accessSchema = z.object({
    app: z.string().regex(/^[a-z0-9][a-z0-9_-]{1,31}$/),
    choice: z.enum(['default', 'allow', 'deny']),
    reason: z.string().trim().min(1).max(500),
  });
  action('app-access', 'apps_access', async ({ s, u, body, req }) => {
    const parsed = accessSchema.safeParse(body);
    if (!parsed.success) return { err: a('Escolha o acesso e informe o motivo.') };
    let r: Awaited<ReturnType<typeof setAppAccess>>;
    try {
      r = await setAppAccess(db, {
        userId: u.id,
        appKey: parsed.data.app,
        choice: parsed.data.choice,
        reason: parsed.data.reason,
        actorId: s.user.id,
      });
    } catch {
      return { err: a('Produto desconhecido.') };
    }
    if (!r.changed) return { err: a('Nada mudou.') };
    // Tirar o acesso: tokens do produto param de renovar na hora (findAccount) e o produto é avisado.
    const notice =
      r.next === false
        ? await productLogout(provider, db, u.id, parsed.data.app)
        : { notified: 0, failed: 0 };
    await adminAudit(s, req, 'admin.member.app-access', u.id, 'success', {
      app: parsed.data.app,
      previous: r.previous,
      next: r.next,
      reason: parsed.data.reason,
      ...notice,
    });
    return { ok: a('Acesso ao produto atualizado.') };
  });

  // ───────────────────────── Ações em massa ─────────────────────────
  const bulkSchema = z.object({
    action: z.enum(['app-allow', 'app-deny', 'app-default', 'revoke-sessions', 'block', 'unblock']),
    app: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{1,31}$/)
      .optional(),
    reason: z.string().trim().min(1).max(500),
    ids: z.union([z.string(), z.array(z.string())]).transform((v) => (Array.isArray(v) ? v : [v])),
  });
  app.post(
    `${BASE}/members/bulk`,
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const raw = (req.body ?? {}) as Record<string, unknown>;
      const isApp = typeof raw.action === 'string' && raw.action.startsWith('app-');
      const g = await guardPost(req, reply, isApp ? 'apps_access' : 'users_manage');
      if (!g) return reply;
      const parsed = bulkSchema.safeParse(g.body);
      const list = `${BASE}/members`;
      if (!parsed.success) {
        return back(reply, list, { err: a('Selecione membros, a ação e informe o motivo.') });
      }
      const { action: act, reason } = parsed.data;
      const ids = [...new Set(parsed.data.ids.filter((x) => /^[A-Za-z0-9]{6}$/.test(x)))].slice(
        0,
        200,
      );
      if (!ids.length) return back(reply, list, { err: a('Nenhum membro selecionado.') });
      if (isApp && !parsed.data.app) return back(reply, list, { err: a('Escolha o produto.') });
      const targets = await db.query<{ id: string; public_id: string; status: string }>(
        'select id, public_id, status from users where public_id = any($1::text[])',
        [ids],
      );
      const superAdmin = g.s.roles.includes('super_admin');
      let done = 0;
      let skipped = 0;
      for (const u of targets) {
        const roles = await rolesOf(db, u.id);
        // Mesmas regras da ficha: nunca a própria conta; equipe só com super_admin; conta admin nunca.
        if (
          u.id === g.s.user.id ||
          (roles.length && !superAdmin) ||
          roles.includes('super_admin')
        ) {
          skipped++;
          continue;
        }
        let changed = false;
        let meta: Record<string, unknown> = { reason, bulk: true };
        if (isApp) {
          const choice = act === 'app-allow' ? 'allow' : act === 'app-deny' ? 'deny' : 'default';
          try {
            const r = await setAppAccess(db, {
              userId: u.id,
              appKey: parsed.data.app ?? '',
              choice,
              reason,
              actorId: g.s.user.id,
            });
            changed = r.changed;
            const notice =
              r.changed && r.next === false
                ? await productLogout(provider, db, u.id, parsed.data.app ?? '')
                : { notified: 0, failed: 0 };
            meta = { ...meta, app: parsed.data.app, previous: r.previous, next: r.next, ...notice };
          } catch {
            return back(reply, list, { err: a('Produto desconhecido.') });
          }
        } else if (act === 'revoke-sessions') {
          meta = { ...meta, revoked: await revokeAll(u.id) };
          changed = true;
        } else if (act === 'block' && u.status === 'active') {
          await db.query(
            `update users set status = 'suspended', blocked_at = now(), blocked_by = $2, block_reason = $3, updated_at = now()
              where id = $1 and status = 'active'`,
            [u.id, g.s.user.id, reason],
          );
          meta = { ...meta, revoked: await revokeAll(u.id) };
          changed = true;
        } else if (act === 'unblock' && u.status === 'suspended') {
          await db.query(
            `update users set status = 'active', blocked_at = null, blocked_by = null, block_reason = null, updated_at = now()
              where id = $1 and status = 'suspended'`,
            [u.id],
          );
          changed = true;
        }
        if (changed) {
          done++;
          const auditAction = isApp ? 'admin.member.app-access' : `admin.member.${act}`;
          await adminAudit(g.s, req, auditAction, u.id, 'success', meta);
        } else skipped++;
      }
      return back(reply, list, {
        ok: a('{done} membro(s) alterado(s); {skipped} sem mudança ou protegido(s).', {
          done,
          skipped: skipped + (ids.length - targets.length),
        }),
      });
    },
  );

  // Nota: suporte (users_view) também anota, inclusive em contas da equipe.
  action(
    'note',
    'users_view',
    async ({ s, u, body, req }) => {
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '';
      if (!note) return { err: a('A nota está vazia.') };
      await db.query(
        'insert into admin_user_notes (user_id, author_id, body) values ($1, $2, $3)',
        [u.id, s.user.id, note],
      );
      await adminAudit(s, req, 'admin.member.note', u.id, 'success');
      return { ok: a('Nota adicionada.') };
    },
    true,
  );
}

function memberCell(r: MemberRow, full = false): string {
  const meta = full ? `<code class="gp-id">${e(r.public_id)}</code> · ${e(r.email)}` : e(r.email);
  return `<div class="member-cell">${hexAvatar(r.display_name, 'sm')}<div><a href="${BASE}/members/${e(r.public_id)}">${e(r.display_name)}</a>${full && r.country ? ` ${flagCode(r.country)}` : ''}<small>${meta}</small></div></div>`;
}

const ACTION_LABELS: Record<string, () => string> = {
  'auth.login': () => a('Login com senha'),
  'auth.login_link_used': () => a('Login por link'),
  'auth.login_link_requested': () => a('Pediu link de acesso'),
  'auth.mfa_verify': () => a('Código MFA'),
  'auth.mfa_code_sent': () => a('Código MFA enviado'),
  'auth.register': () => a('Cadastro'),
  'admin.member.block': () => a('Bloqueou'),
  'admin.member.unblock': () => a('Desbloqueou'),
  'admin.member.revoke-sessions': () => a('Encerrou sessões'),
  'admin.member.send-reset': () => a('Enviou redefinição de senha'),
  'admin.member.resend-verification': () => a('Reenviou verificação'),
  'admin.member.verify-email': () => a('Marcou e-mail verificado'),
  'admin.member.disable-mfa': () => a('Desligou MFA'),
  'admin.member.update': () => a('Editou perfil'),
  'admin.member.note': () => a('Adicionou nota'),
  'admin.member.create': () => a('Criou membro'),
  'admin.member.export': () => a('Exportou CSV'),
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action]?.() ?? action;
}
