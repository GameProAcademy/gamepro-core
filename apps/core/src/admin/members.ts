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
 * anti-CSRF. Textos do Admin em pt-BR (equipe interna), como o Admin de cobrança.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import { sendVerificationEmail } from '../account/routes.js';
import { sessionUser } from '../billing/account-routes.js';
import { effectiveEntitlements } from '../billing/entitlements.js';
import { toCsv } from '../billing/metrics.js';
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
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { enqueueEmail, type MailConfig } from '../mail/outbox.js';
import { hexAvatar } from '../ui/art.js';

export interface MembersAdminOptions {
  issuer: string;
  mail: MailConfig;
  csrfKey: string;
  maxSessionAgeSeconds?: number;
}

interface Session {
  user: UserRecord;
  roles: AdminRole[];
  csrf: string;
  locale: Locale;
}

const BASE = '/account/admin';
const PAGE_SIZE = 50;
const LOCALE: Locale = 'pt-BR';
const SIGN_OUT = '/oauth/logout?client_id=gamepro-account';
/** Tipos de dado do oidc-provider ligados a uma conta (sessões, consentimentos e tokens). */
const SESSION_MODELS = ['Session', 'Grant', 'AccessToken', 'RefreshToken', 'AuthorizationCode'];

const dt = (v: string | null | undefined) =>
  v
    ? new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Sao_Paulo',
      }).format(new Date(v))
    : '—';

const flagName = (code: string | null) =>
  code ? countryLabel(LOCALE, code) : '<span class="hint">—</span>';

function statusBadge(status: string): string {
  if (status === 'active') return '<span class="badge badge-ok">Ativo</span>';
  if (status === 'suspended') return '<span class="badge badge-danger">Bloqueado</span>';
  if (status === 'locked') return '<span class="badge badge-warn">Travado</span>';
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
}

const MEMBER_SELECT = `
  select u.id, u.public_id, u.status, p.display_name, e.email, (e.verified_at is not null) as verified,
         u.mfa_email_enabled as mfa, p.country, u.created_at, u.last_login_at,
         host(u.signup_ip) as signup_ip, host(u.last_ip) as last_ip,
         (select string_agg(r.role, ', ' order by r.role) from admin_role_assignments r
           where r.user_id = u.id and r.revoked_at is null) as roles
    from users u
    join user_profiles p on p.user_id = u.id
    join user_emails e on e.user_id = u.id and e.is_primary`;

const filterSchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  status: z.enum(['all', 'active', 'suspended']).optional().default('all'),
  verified: z.enum(['all', 'yes', 'no']).optional().default('all'),
  mfa: z.enum(['all', 'yes', 'no']).optional().default('all'),
  staff: z.enum(['all', 'yes']).optional().default('all'),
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
  if (f.staff === 'yes') {
    where.push(
      'exists (select 1 from admin_role_assignments r where r.user_id = u.id and r.revoked_at is null)',
    );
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
    active: 'admin' | 'members',
    title: string,
    body: string,
  ) {
    return reply
      .code(code)
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(accountPage({ locale: LOCALE, active, title, content: body, signOutHref: SIGN_OUT }));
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
        'Acesso negado',
        `${hudHead('Administração', 'Acesso negado')}${alertBox('error', msg)}`,
      );
      return null;
    };
    if (!can(roles, 'users_view'))
      return deny(403, 'Sua conta não tem acesso à administração de membros.', 'no_role');
    if (s.user.mfa_email_enabled && !s.amr.includes('otp')) {
      return deny(
        403,
        'Sua conta tem verificação em duas etapas: saia e entre de novo usando o código do e-mail.',
        'mfa_session_required',
      );
    }
    if (Date.now() / 1000 - s.loginTs > maxAge) {
      return deny(401, 'Sessão administrativa expirada. Saia e entre de novo.', 'stale_login');
    }
    if (!can(roles, perm)) return deny(403, 'Seu papel não permite esta ação.', 'permission');
    return { user: s.user, roles, csrf: csrfFor(s.user.id, s.loginTs), locale: LOCALE };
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
      `${path}?${new URLSearchParams(msg.ok ? { ok: msg.ok } : { err: msg.err ?? 'Erro' })}`,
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
    const body = `${hudHead('Administração // GamePro ID', 'Centro de comando', 'Membros, acessos e segurança do ecossistema.', 'HQ')}
${statTiles([
  { icon: 'users', label: 'Membros', value: big(total), tone: 'ct' },
  { icon: 'bolt', label: 'Ativos nas últimas 24 h', value: big(m?.seen24 ?? 0), tone: 'ok' },
  {
    icon: 'userPlus',
    label: 'Novos (24 h / 7 dias)',
    value: big(`${m?.new24 ?? 0} / ${m?.new7 ?? 0}`),
  },
  { icon: 'ban', label: 'Bloqueados', value: big(m?.blocked ?? 0), tone: 't' },
  { icon: 'mail', label: 'E-mail verificado', value: big(pct(m?.verified ?? 0)) },
  { icon: 'shield', label: 'Com MFA', value: big(pct(m?.mfa ?? 0)) },
  { icon: 'crown', label: 'Equipe (papéis ativos)', value: big(m?.staff ?? 0) },
])}
<div class="action-grid">
  <a class="btn" href="${BASE}/members">Ver todos os membros</a>
  ${can(s.roles, 'users_manage') ? `<a class="btn btn-ghost" href="${BASE}/members/new">Criar membro</a>` : ''}
</div>
${hudCard(
  'Cadastros recentes',
  recent.length
    ? `<div class="table-wrap"><table class="data"><tbody>${recent
        .map(
          (r) =>
            `<tr><td>${memberCell(r)}</td><td>${flagName(r.country)}</td><td>${statusBadge(r.status)}</td><td class="num">${dt(r.created_at)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : '<p class="hint">Nenhum membro ainda.</p>',
  { icon: 'userPlus', tag: 'SPAWN' },
)}
${hudCard(
  'Países',
  countries.length
    ? `<ul class="chips">${countries.map((c) => `<li class="chip">${countryLabel(LOCALE, c.country)} · ${c.n}</li>`).join('')}</ul>`
    : '<p class="hint">Sem países informados.</p>',
  { icon: 'globe', tag: 'MAP' },
)}
${hudCard(
  'Últimas ações da equipe',
  actions.length
    ? `<ul class="timeline">${actions
        .map(
          (a) =>
            `<li class="${a.outcome === 'success' ? '' : 'fail'}"><time>${dt(a.occurred_at)}</time><span>${e(actionLabel(a.action))}${a.target ? ` · <a href="${BASE}/members/${e(a.target)}"><code>${e(a.target)}</code></a>` : ''}</span><span class="hint">${e(a.actor ?? 'sistema')}</span></li>`,
        )
        .join('')}</ul>`
    : '<p class="hint">Nenhuma ação registrada.</p>',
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
    const qs = (over: Partial<Filters>) =>
      new URLSearchParams(
        Object.entries({ ...f, ...over }).map(([k, v]) => [k, String(v)]),
      ).toString();
    const opt = (name: string, current: string, values: [string, string][]) =>
      `<select name="${name}" id="f-${name}">${values
        .map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${l}</option>`)
        .join('')}</select>`;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const table = rows.length
      ? `<div class="table-wrap"><table class="data"><thead><tr><th>Membro</th><th>ID</th><th>País</th><th>Status</th><th>E-mail</th><th>MFA</th><th>Cadastro</th><th>Último acesso</th></tr></thead><tbody>${rows
          .map(
            (r) =>
              `<tr><td>${memberCell(r)}</td><td><code class="gp-id">${e(r.public_id)}</code></td><td>${flagName(r.country)}</td><td>${statusBadge(r.status)}</td>
<td>${r.verified ? '<span class="badge badge-ok">Verificado</span>' : '<span class="badge badge-warn">Pendente</span>'}</td>
<td>${r.mfa ? '<span class="badge badge-ok">Ligada</span>' : '<span class="hint">—</span>'}</td>
<td class="when">${dt(r.created_at)}${ips && r.signup_ip ? `<br><span class="ip">${e(r.signup_ip)}</span>` : ''}</td>
<td class="when">${dt(r.last_login_at)}${ips && r.last_ip ? `<br><span class="ip">${e(r.last_ip)}</span>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : '<p class="hint">Nenhum membro encontrado com esses filtros.</p>';
    const body = `${hudHead('Administração // Membros', 'Membros', `${total} encontrado(s).`, 'ROSTER')}
${flash(req)}
<form class="toolbar" method="get" action="${BASE}/members">
  <div class="field grow"><label for="f-q">Buscar</label><input id="f-q" name="q" value="${e(f.q)}" placeholder="Nome, e-mail, ID${ips ? ' ou IP' : ''}" autocomplete="off"></div>
  <div class="field"><label for="f-status">Status</label>${opt('status', f.status, [
    ['all', 'Todos'],
    ['active', 'Ativos'],
    ['suspended', 'Bloqueados'],
  ])}</div>
  <div class="field"><label for="f-verified">E-mail</label>${opt('verified', f.verified, [
    ['all', 'Todos'],
    ['yes', 'Verificado'],
    ['no', 'Pendente'],
  ])}</div>
  <div class="field"><label for="f-mfa">MFA</label>${opt('mfa', f.mfa, [
    ['all', 'Todos'],
    ['yes', 'Ligada'],
    ['no', 'Desligada'],
  ])}</div>
  <div class="field"><label for="f-staff">Equipe</label>${opt('staff', f.staff, [
    ['all', 'Todos'],
    ['yes', 'Só equipe'],
  ])}</div>
  <div class="field"><label for="f-sort">Ordem</label>${opt('sort', f.sort, [
    ['new', 'Mais novos'],
    ['old', 'Mais antigos'],
    ['login', 'Último acesso'],
    ['name', 'Nome'],
  ])}</div>
  <button class="btn" type="submit">Filtrar</button>
</form>
<div class="action-grid">
  ${can(s.roles, 'users_manage') ? `<a class="btn btn-ghost" href="${BASE}/members/new">Criar membro</a>` : ''}
  <a class="btn btn-ghost" href="${BASE}/members.csv?${qs({ page: 1 })}">Exportar CSV</a>
</div>
${table}
<nav class="pager" aria-label="Páginas"><span>Página ${f.page} de ${pages}</span><span>${f.page > 1 ? `<a href="${BASE}/members?${qs({ page: f.page - 1 })}">← Anterior</a>` : ''} ${f.page < pages ? `<a href="${BASE}/members?${qs({ page: f.page + 1 })}">Próxima →</a>` : ''}</span></nav>`;
    return page(reply, 200, 'members', 'Membros', body);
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
    `${hudHead('Administração // Membros', 'Criar membro', 'A pessoa recebe um convite para definir a própria senha. A equipe nunca define nem vê senhas.', 'SPAWN')}
${msg}
${hudCard(
  'Dados do membro',
  `<form method="post" action="${BASE}/members">
  ${hidden(s)}
  <div class="field"><label for="displayName">Nome de exibição</label><input id="displayName" name="displayName" required maxlength="80" value="${e(values.displayName ?? '')}"></div>
  <div class="field"><label for="email">E-mail</label><input id="email" name="email" type="email" required maxlength="254" value="${e(values.email ?? '')}"></div>
  <div class="field"><label for="locale">Idioma da conta</label><select id="locale" name="locale">${LOCALES.map((l) => `<option value="${l}"${l === (values.locale ?? 'pt-BR') ? ' selected' : ''}>${e(LANGUAGE_NAMES[l])}</option>`).join('')}</select></div>
  ${countryField(LOCALE, values.country ?? null)}
  <label class="check"><input type="checkbox" name="invite" value="1" checked> Enviar convite por e-mail (link de 72 h para criar a senha)</label>
  <button class="btn" type="submit">Criar membro</button>
</form>`,
  { icon: 'userPlus' },
)}`;

  app.get(`${BASE}/members/new`, async (req, reply) => {
    const s = await guard(req, reply, 'users_manage');
    if (!s) return reply;
    return page(reply, 200, 'members', 'Criar membro', createForm(s));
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
          'Criar membro',
          createForm(g.s, alertBox('error', 'Confira nome, e-mail e idioma.'), values),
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
          'Criar membro',
          createForm(g.s, alertBox('error', 'Este e-mail já tem um GamePro ID.'), values),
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
        ok: invited ? 'Membro criado e convite enviado.' : 'Membro criado (sem convite).',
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
        'Membro',
        `${hudHead('Administração // Membros', 'Membro não encontrado')}<a class="btn btn-ghost" href="${BASE}/members">Voltar</a>`,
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
                where r.user_id = u.id and r.revoked_at is null) as roles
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
    const body = `${hudHead('Administração // Ficha do membro', u.display_name, `${e(u.email)} · ID <code class="gp-id">${e(u.public_id)}</code>`, blocked ? 'BLOCKED' : 'ACTIVE')}
${flash(req)}
${blocked ? alertBox('error', `Conta bloqueada em ${dt(extra?.blocked_at)}${extra?.blocked_by ? ` por ${extra.blocked_by}` : ''}. Motivo: ${extra?.block_reason ?? '—'}`) : ''}
${self ? alertBox('info', 'Esta é a sua conta: ações administrativas sobre ela ficam desativadas.') : ''}
${protectedTarget ? alertBox('info', 'Membro da equipe: só um super_admin pode agir sobre esta conta.') : ''}
${statTiles([
  { icon: 'target', label: 'Status', value: statusBadge(u.status), tone: blocked ? 't' : 'ok' },
  {
    icon: 'mail',
    label: 'E-mail',
    value: u.email_verified
      ? '<span class="badge badge-ok">Verificado</span>'
      : '<span class="badge badge-warn">Pendente</span>',
  },
  {
    icon: 'shield',
    label: 'MFA',
    value: u.mfa_email_enabled
      ? '<span class="badge badge-ok">Ligada</span>'
      : '<span class="badge badge-warn">Desligada</span>',
  },
  { icon: 'clock', label: 'Último acesso', value: e(dt(extra?.last_login_at)), tone: 'ct' },
])}
${hudCard(
  'Perfil e rastro de acesso',
  `<div class="pc-top">${hexAvatar(u.display_name)}<div class="pc-id"><strong class="pc-name">${e(u.display_name)}</strong><span class="pc-meta">${flagName(u.country)}</span></div></div>
<dl class="kv">
  <dt>Identificador</dt><dd><code class="gp-id">${e(u.public_id)}</code> <span class="hint mono">${e(u.id)}</span></dd>
  <dt>E-mail</dt><dd>${e(u.email)}</dd>
  <dt>Idioma</dt><dd>${e(LANGUAGE_NAMES[u.preferred_locale])}</dd>
  <dt>País</dt><dd>${u.country ? e(countryName(u.country, LOCALE)) : '—'}</dd>
  <dt>Cadastro</dt><dd>${dt(u.created_at)}</dd>
  ${ipRow('IP do cadastro', extra?.signup_ip)}
  <dt>Último acesso</dt><dd>${dt(extra?.last_login_at)}</dd>
  ${ipRow('Último IP', extra?.last_ip)}
  <dt>Papéis</dt><dd>${extra?.roles ? e(extra.roles) : '<span class="hint">nenhum</span>'}</dd>
</dl>`,
  { icon: 'id', tag: 'PLAYER' },
)}
${
  manage
    ? hudCard(
        'Ações',
        canAct
          ? `<div class="action-grid">
  ${
    blocked
      ? act('unblock', 'Desbloquear conta', 'btn')
      : `<form method="post" action="${BASE}/members/${e(u.public_id)}/block" data-confirm="Bloquear ${e(u.display_name)}? A pessoa perde o acesso na hora.">${hidden(s)}<div class="field"><label for="reason">Motivo do bloqueio</label><textarea id="reason" name="reason" required maxlength="500" placeholder="Ex.: chargeback, abuso, pedido do titular"></textarea></div><button class="btn btn-danger" type="submit">Bloquear conta</button></form>`
  }
  ${act('revoke-sessions', `Encerrar sessões (${sessions.length})`, 'btn btn-ghost', 'Encerrar todas as sessões e tokens deste membro?')}
  ${act('send-reset', 'Enviar redefinição de senha')}
  ${u.email_verified ? '' : act('resend-verification', 'Reenviar verificação de e-mail')}
  ${u.email_verified ? '' : act('verify-email', 'Marcar e-mail como verificado', 'btn btn-ghost', 'Confirmar que o e-mail pertence a esta pessoa?')}
  ${u.mfa_email_enabled ? act('disable-mfa', 'Desligar MFA (perdeu o e-mail)', 'btn btn-danger', 'Desligar a verificação em duas etapas? Só faça isso após confirmar a identidade.') : ''}
</div>`
          : '<p class="hint">Sem ações disponíveis para esta conta.</p>',
        { icon: 'bolt', tag: 'UTILITY' },
      )
    : ''
}
${
  manage && canAct
    ? hudCard(
        'Editar perfil',
        `<form method="post" action="${BASE}/members/${e(u.public_id)}/update">${hidden(s)}
  <div class="field"><label for="displayName">Nome de exibição</label><input id="displayName" name="displayName" required maxlength="80" value="${e(u.display_name)}"></div>
  <div class="field"><label for="locale">Idioma</label><select id="locale" name="locale">${LOCALES.map((l) => `<option value="${l}"${l === u.preferred_locale ? ' selected' : ''}>${e(LANGUAGE_NAMES[l])}</option>`).join('')}</select></div>
  ${countryField(LOCALE, u.country)}
  <button class="btn btn-ghost" type="submit">Salvar perfil</button></form>`,
        { icon: 'note' },
      )
    : ''
}
${hudCard(
  `Sessões ativas (${sessions.length})`,
  sessions.length
    ? `<ul class="timeline">${sessions.map((x) => `<li><time>${x.login ? dt(new Date(Number(x.login) * 1000).toISOString()) : '—'}</time><span>Sessão SSO</span><span class="hint">expira ${dt(x.expires_at)}</span></li>`).join('')}</ul>`
    : '<p class="hint">Nenhuma sessão ativa.</p>',
  { icon: 'power', tag: 'LIVE' },
)}
${hudCard(
  'Apps conectados e acessos',
  `${apps.length ? `<ul class="chips">${apps.map((a) => `<li class="chip">${e(a.name ?? a.client)}</li>`).join('')}</ul>` : '<p class="hint">Nenhum app conectado.</p>'}
  ${ents.length ? `<ul class="chips">${ents.map((x) => `<li class="chip">${e(x.app)} · ${e(x.entitlement)}</li>`).join('')}</ul>` : '<p class="hint">Sem acessos pagos.</p>'}`,
  { icon: 'link', tag: 'LOADOUT' },
)}
${hudCard(
  'Histórico de acesso',
  history.length
    ? `<ul class="timeline">${history.map((h) => `<li class="${h.outcome === 'success' ? '' : 'fail'}"><time>${dt(h.occurred_at)}</time><span>${e(actionLabel(h.action))} · ${h.outcome === 'success' ? 'ok' : e(h.outcome)}</span><span class="${ips ? 'ip' : 'hint'}">${ips && h.ip ? e(h.ip) : ''}</span></li>`).join('')}</ul>`
    : '<p class="hint">Sem registros.</p>',
  { icon: 'clock', tag: 'DEMO' },
)}
${hudCard(
  'Notas internas',
  `<form method="post" action="${BASE}/members/${e(u.public_id)}/note">${hidden(s)}<div class="field"><label for="note">Nova nota (só a equipe vê)</label><textarea id="note" name="note" required maxlength="2000"></textarea></div><button class="btn btn-ghost" type="submit">Adicionar nota</button></form>
  ${notes.length ? `<ul class="timeline">${notes.map((n) => `<li><time>${dt(n.created_at)}</time><span>${e(n.body)}</span><span class="hint">${e(n.author ?? '')}</span></li>`).join('')}</ul>` : ''}`,
  { icon: 'note', tag: 'COMMS' },
)}
${hudCard(
  'Ações da equipe nesta conta',
  staffLog.length
    ? `<ul class="timeline">${staffLog.map((a) => `<li class="${a.outcome === 'success' ? '' : 'fail'}"><time>${dt(a.occurred_at)}</time><span>${e(actionLabel(a.action))}${typeof a.metadata.reason === 'string' ? ` · ${e(a.metadata.reason)}` : ''}</span><span class="hint">${e(a.actor ?? '')}</span></li>`).join('')}</ul>`
    : '<p class="hint">Nenhuma ação registrada.</p>',
  { icon: 'shield', tag: 'AUDIT' },
)}
<a class="btn btn-ghost" href="${BASE}/members">← Voltar para a lista</a>`;
    return page(reply, 200, 'members', u.display_name, body);
  });

  // ───────────────────────── Ações ─────────────────────────
  type Handler = (ctx: {
    s: Session;
    u: UserRecord;
    body: Record<string, unknown>;
    req: FastifyRequest;
  }) => Promise<{ ok?: string; err?: string }>;

  function action(path: string, perm: Permission, handler: Handler, allowSelfAndStaff = false) {
    app.post(
      `${BASE}/members/:pid/${path}`,
      { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (req, reply) => {
        const g = await guardPost(req, reply, perm);
        if (!g) return reply;
        const u = await target(req);
        if (!u) return back(reply, `${BASE}/members`, { err: 'Membro não encontrado.' });
        const roles = await rolesOf(db, u.id);
        if (!allowSelfAndStaff) {
          if (u.id === g.s.user.id) {
            await adminAudit(g.s, req, `admin.member.${path}`, u.id, 'denied', { reason: 'self' });
            return back(reply, `${BASE}/members/${u.public_id}`, {
              err: 'Você não pode fazer isso na própria conta.',
            });
          }
          if (roles.length && !g.s.roles.includes('super_admin')) {
            await adminAudit(g.s, req, `admin.member.${path}`, u.id, 'denied', {
              reason: 'staff_target',
            });
            return back(reply, `${BASE}/members/${u.public_id}`, {
              err: 'Só um super_admin pode agir sobre membros da equipe.',
            });
          }
        }
        const result = await handler({ s: g.s, u, body: g.body, req });
        return back(reply, `${BASE}/members/${u.public_id}`, result);
      },
    );
  }

  async function revokeAll(userId: string): Promise<number> {
    const rows = await db.query(
      `delete from oidc_payloads where model = any($1::text[]) and payload->>'accountId' = $2 returning id`,
      [SESSION_MODELS, userId],
    );
    return rows.length;
  }

  action('block', 'users_manage', async ({ s, u, body, req }) => {
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (!reason) return { err: 'Informe o motivo do bloqueio.' };
    if (u.status === 'suspended') return { err: 'A conta já está bloqueada.' };
    await db.query(
      `update users set status = 'suspended', blocked_at = now(), blocked_by = $2, block_reason = $3, updated_at = now()
        where id = $1 and status = 'active'`,
      [u.id, s.user.id, reason],
    );
    // Bloquear sem encerrar sessões deixaria tokens vivos até expirarem.
    const revoked = await revokeAll(u.id);
    await adminAudit(s, req, 'admin.member.block', u.id, 'success', { reason, revoked });
    return { ok: `Conta bloqueada e ${revoked} sessão(ões)/token(s) encerrados.` };
  });

  action('unblock', 'users_manage', async ({ s, u, req }) => {
    if (u.status !== 'suspended') return { err: 'A conta não está bloqueada.' };
    await db.query(
      `update users set status = 'active', blocked_at = null, blocked_by = null, block_reason = null, updated_at = now()
        where id = $1 and status = 'suspended'`,
      [u.id],
    );
    await adminAudit(s, req, 'admin.member.unblock', u.id, 'success');
    return { ok: 'Conta desbloqueada.' };
  });

  action('revoke-sessions', 'users_manage', async ({ s, u, req }) => {
    const revoked = await revokeAll(u.id);
    await adminAudit(s, req, 'admin.member.revoke-sessions', u.id, 'success', { revoked });
    return { ok: `${revoked} sessão(ões)/token(s) encerrados.` };
  });

  action('send-reset', 'users_manage', async ({ s, u, req }) => {
    if (u.status !== 'active') return { err: 'Conta bloqueada: desbloqueie antes.' };
    const token = await issueToken(db, u.id, 'password_reset', req.ip);
    if (!token) return { err: 'Limite de envios por hora atingido.' };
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
    return { ok: 'E-mail de redefinição enviado.' };
  });

  action('resend-verification', 'users_manage', async ({ s, u, req }) => {
    if (u.email_verified) return { err: 'E-mail já verificado.' };
    await sendVerificationEmail(
      db,
      opts.mail,
      opts.issuer,
      { id: u.id, email: u.email, displayName: u.display_name, locale: u.preferred_locale },
      req.ip,
    );
    await adminAudit(s, req, 'admin.member.resend-verification', u.id, 'success');
    return { ok: 'E-mail de verificação reenviado.' };
  });

  action('verify-email', 'users_manage', async ({ s, u, req }) => {
    await db.query(
      'update user_emails set verified_at = coalesce(verified_at, now()) where user_id = $1 and is_primary',
      [u.id],
    );
    await adminAudit(s, req, 'admin.member.verify-email', u.id, 'success');
    return { ok: 'E-mail marcado como verificado.' };
  });

  action('disable-mfa', 'users_manage', async ({ s, u, req }) => {
    if (!u.mfa_email_enabled) return { err: 'A MFA já está desligada.' };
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
    return { ok: 'MFA desligada; a pessoa foi avisada por e-mail.' };
  });

  const updateSchema = z.object({
    displayName: z.string().trim().min(1).max(80),
    locale: z.enum(LOCALES),
    country: z.string().optional(),
  });
  action('update', 'users_manage', async ({ s, u, body, req }) => {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return { err: 'Confira nome e idioma.' };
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
    return { ok: 'Perfil atualizado.' };
  });

  // Nota: suporte (users_view) também anota, inclusive em contas da equipe.
  action(
    'note',
    'users_view',
    async ({ s, u, body, req }) => {
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '';
      if (!note) return { err: 'A nota está vazia.' };
      await db.query(
        'insert into admin_user_notes (user_id, author_id, body) values ($1, $2, $3)',
        [u.id, s.user.id, note],
      );
      await adminAudit(s, req, 'admin.member.note', u.id, 'success');
      return { ok: 'Nota adicionada.' };
    },
    true,
  );
}

function memberCell(r: MemberRow): string {
  return `<div class="member-cell">${hexAvatar(r.display_name, 'sm')}<div><a href="${BASE}/members/${e(r.public_id)}">${e(r.display_name)}</a><small>${e(r.email)}</small></div></div>`;
}

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Login com senha',
  'auth.login_link_used': 'Login por link',
  'auth.login_link_requested': 'Pediu link de acesso',
  'auth.mfa_verify': 'Código MFA',
  'auth.mfa_code_sent': 'Código MFA enviado',
  'auth.register': 'Cadastro',
  'admin.member.block': 'Bloqueou',
  'admin.member.unblock': 'Desbloqueou',
  'admin.member.revoke-sessions': 'Encerrou sessões',
  'admin.member.send-reset': 'Enviou redefinição de senha',
  'admin.member.resend-verification': 'Reenviou verificação',
  'admin.member.verify-email': 'Marcou e-mail verificado',
  'admin.member.disable-mfa': 'Desligou MFA',
  'admin.member.update': 'Editou perfil',
  'admin.member.note': 'Adicionou nota',
  'admin.member.create': 'Criou membro',
  'admin.member.export': 'Exportou CSV',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}
