/**
 * Bônus do plano anual em /account/bonus (dono, 01/01/2027).
 *
 * O item aparece para todos. Quem tem o direito `academy:bonus_content` (Passe anual vigente ou conta admin) abre os
 * bônus; os demais veem os mesmos cards fechados, com o botão para o anual: troca pela Stripe para quem paga o
 * mensal, checkout do anual para quem não tem assinatura. O conteúdo só sai do servidor para quem
 * tem o direito.
 */
import type { FastifyInstance } from 'fastify';
import type Provider from 'oidc-provider';
import { marketFor, send, sessionUser } from '../billing/account-routes.js';
import { sellablePrices } from '../billing/catalog.js';
import { trialDaysFor, type BillingRuntime } from '../billing/checkout.js';
import { createYearlyUpgrade, yearlyTarget } from '../billing/upgrade.js';
import type { Db } from '../db/db.js';
import { bt } from '../i18n/billing-messages.js';
import { pageLocale } from '../i18n/page-locale.js';
import type { Locale, UserRecord } from '../identity/users.js';
import { accountPage, alertBox, escapeHtml as e, hudHead } from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { formatMoney } from '../mail/billing-templates.js';
import { icon } from '../ui/art.js';
import { bonusAccess, bonusState, type BonusAccess } from './access.js';
import { BONUSES, UI, pick, type T5 } from './content.js';
import { toolDocument } from './tools/shared.js';

const BASE = '/account/bonus';
const day = (d: Date, l: Locale) =>
  new Intl.DateTimeFormat(l, { dateStyle: 'long', timeZone: 'UTC' }).format(d);

export function registerBonusRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  rt: BillingRuntime,
): void {
  const issuerOrigin = new URL(rt.issuer).origin;
  const page = (l: Locale, title: string, content: string) =>
    accountPage({
      locale: l,
      active: 'bonus',
      title,
      content,
      signOutHref: '/oauth/logout?client_id=gamepro-account',
    });
  const q = (l: Locale) => `?lang=${encodeURIComponent(l)}`;

  /** Chamada para o anual, conforme a situação da pessoa. */
  async function yearlyCta(user: UserRecord, l: Locale, req: Parameters<typeof marketFor>[2]) {
    const t = (x: T5) => e(pick(x, l));
    const box = (price: string, action: string, hint: string) =>
      `<section class="card-block bonus-cta" data-bonus-cta><h2>${t(UI.ctaTitle)}</h2>${price ? `<p class="bonus-price">${price}</p>` : ''}${action}${hint ? `<p class="hint">${hint}</p>` : ''}</section>`;
    const perYear = (amount: number, currency: string) =>
      e(pick(UI.perYear, l).replace('{amount}', formatMoney(amount, currency, l)));

    const target = rt.stripe ? await yearlyTarget(db, rt, user.id) : null;
    if (target)
      return box(
        perYear(target.amount, target.currency),
        `<form method="post" action="${BASE}/upgrade${q(l)}"><button class="btn" type="submit">${t(UI.switchCta)}</button></form>`,
        t(UI.switchHint),
      );
    const live = await db.query(
      `select 1 from billing_subscriptions s join billing_customers c on c.id = s.customer_id
        where c.user_id = $1 and c.link_status = 'linked' and s.livemode = $2
          and s.access_status in ('active', 'grace', 'suspended') limit 1`,
      [user.id, rt.livemode],
    );
    const manage = `<a class="btn" href="/account/subscription${q(l)}">${t(UI.manageCta)}</a>`;
    if (live.length) return box('', manage, t(UI.manageHint));
    const market = await marketFor(db, rt, req, user);
    const price = (await sellablePrices(db, rt.livemode)).find(
      (p) => p.market === market && p.recurring_interval === 'year',
    );
    if (!price) return box('', manage, '');
    const trialDays = await trialDaysFor(db, rt.livemode, { userId: user.id, email: user.email });
    return box(
      perYear(price.unit_amount, price.currency),
      `<form method="post" action="/account/subscription/checkout${q(l)}"><input type="hidden" name="price" value="${e(price.stripe_price_id)}"><button class="btn" type="submit">${t(UI.subscribeCta)}</button></form>`,
      trialDays > 0 ? e(bt(l, 'trialTerms').replaceAll('{days}', String(trialDays))) : '',
    );
  }

  async function listHtml(
    user: UserRecord,
    l: Locale,
    access: BonusAccess,
    req: Parameters<typeof marketFor>[2],
    notice = '',
  ): Promise<string> {
    const t = (x: T5) => e(pick(x, l));
    const { unlocked } = access;
    const states = BONUSES.map((b) => bonusState(b, access));
    const cards = BONUSES.map((b, i) => {
      const { state, at } = states[i] ?? { state: 'locked', at: null };
      const [ic, tone, label] =
        state === 'open'
          ? ([b.icon, 'ok', UI.unlocked] as const)
          : state === 'waiting'
            ? (['clock', 'info', UI.soonBadge] as const)
            : (['lock', 'warn', UI.onlyYearly] as const);
      const rule = b.waitDays
        ? `<span>${e(pick(UI.waitRule, l).replace('{days}', String(b.waitDays)))}</span>`
        : '';
      const when = at
        ? `<strong>${e(pick(UI.opensOn, l).replace('{date}', day(at, l)))}</strong>`
        : '';
      const inner = `<span class="bonus-icon">${icon(ic)}</span>
  <span class="badge badge-${tone}">${t(label)}</span>
  <h2>${t(b.title)}</h2><p>${t(b.short)}</p>`;
      if (state !== 'open')
        return `<article class="bonus-card is-${state}">${inner}${when || rule ? `<div class="bonus-when">${when}${rule}</div>` : ''}</article>`;
      const blank = b.url ? ' target="_blank" rel="noopener"' : '';
      return `<a class="bonus-card" href="${BASE}/${b.slug}${q(l)}"${blank}>${inner}<span class="bonus-open">${t(b.url ? UI.activate : UI.open)}${icon('arrow')}</span></a>`;
    }).join('\n');
    const lead = !unlocked
      ? UI.lockedLead
      : states.some((x) => x.state === 'waiting')
        ? UI.waitLead
        : UI.openLead;
    const body = BONUSES.length
      ? `<div class="bonus-grid">${cards}</div>`
      : `<section class="bonus-soon"><span class="bonus-icon">${icon('gift')}</span><h2>${t(UI.soonTitle)}</h2><p>${t(unlocked ? UI.soonOpen : UI.soonLocked)}</p></section>`;
    return `${hudHead(`GamePro ID // ${pick(UI.nav, l)}`, pick(UI.nav, l), unlocked && !BONUSES.length ? undefined : t(lead))}
${notice}
${unlocked ? '' : await yearlyCta(user, l, req)}
<div data-bonus="${unlocked ? 'open' : 'locked'}">${body}</div>`;
  }

  app.get(BASE, async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const l = pageLocale(req, s?.user.preferred_locale);
    if (!s) return reply.redirect(`/account/login${q(l)}`, 303);
    const access = await bonusAccess(db, s.user.id);
    const waiting = (req.query as { upgraded?: unknown }).upgraded === '1' && !access.unlocked;
    return send(
      reply,
      200,
      page(
        l,
        pick(UI.nav, l),
        await listHtml(
          s.user,
          l,
          access,
          req,
          waiting ? alertBox('info', pick(UI.waiting, l)) : '',
        ),
      ),
    );
  });

  app.get(`${BASE}/:slug`, async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const l = pageLocale(req, s?.user.preferred_locale);
    if (!s) return reply.redirect(`/account/login${q(l)}`, 303);
    const { slug } = req.params as { slug: string };
    // Endereço desconhecido, pessoa sem o anual ou bônus ainda em espera: volta para a lista, que explica.
    const b = BONUSES.find((x) => x.slug === slug);
    if (!b || bonusState(b, await bonusAccess(db, s.user.id)).state !== 'open')
      return reply.redirect(`${BASE}${q(l)}`, 303);
    await audit(db, {
      actorUserId: s.user.id,
      actorType: 'user',
      action: 'account.bonus.open',
      outcome: 'success',
      ip: req.ip,
      metadata: { bonus: b.slug },
    });
    if (b.url) return reply.redirect(b.url, 303);
    const csp = reply.getHeader('content-security-policy');
    if (b.connect && typeof csp === 'string')
      reply.header(
        'content-security-policy',
        csp.replace("connect-src 'self'", `connect-src 'self' ${b.connect}`),
      );
    return send(
      reply,
      200,
      toolDocument({
        locale: l,
        title: pick(b.title, l),
        backHref: `${BASE}${q(l)}`,
        backLabel: pick(UI.back, l),
        body: b.body?.(l) ?? '',
        guide: b.guide,
      }),
    );
  });

  app.post(
    `${BASE}/upgrade`,
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const s = await sessionUser(provider, db, req, reply);
      const l = pageLocale(req, s?.user.preferred_locale);
      if (!s) return reply.redirect(`/account/login${q(l)}`, 303);
      if (!sameOriginRequest(req, issuerOrigin))
        return reply.code(403).send({ error: 'forbidden' });
      let url: string | null = null;
      try {
        url = await createYearlyUpgrade(db, rt, s.user.id, l);
      } catch (err) {
        req.log.error({ err }, 'yearly upgrade');
      }
      await audit(db, {
        actorUserId: s.user.id,
        actorType: 'user',
        action: 'billing.subscription.upgrade_yearly',
        outcome: url ? 'success' : 'failure',
        ip: req.ip,
      });
      if (url) return reply.redirect(url, 303);
      return send(
        reply,
        502,
        page(
          l,
          pick(UI.nav, l),
          await listHtml(
            s.user,
            l,
            await bonusAccess(db, s.user.id),
            req,
            alertBox('error', pick(UI.failed, l)),
          ),
        ),
      );
    },
  );
}
