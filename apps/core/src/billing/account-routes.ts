import { billingNotice } from './billing-notice.js';
import { getPaymentMode, paymentModeText } from './payment-mode.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import { registerViewer } from '../admin/viewer.js';
import type { Db } from '../db/db.js';
import { bt, type BillingKey } from '../i18n/billing-messages.js';
import { pageLocale } from '../i18n/page-locale.js';
import { consumeToken, peekToken } from '../identity/tokens.js';
import { findUserById, type Locale, type UserRecord } from '../identity/users.js';
import {
  accountPage,
  alertBox,
  CSS_VERSION,
  escapeHtml,
  hudHead,
  JS_VERSION,
} from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { formatMoney } from '../mail/billing-templates.js';
import { formatDate } from '../mail/templates.js';
import { sellablePrices } from './catalog.js';
import { marketForCountry, referenceCountry, type Market } from './region.js';
import type { PublicPlans } from './public-plans.js';
import { isPhone, planOffers, subscribePageHtml } from './subscribe-page.js';
import { visitorCountry } from '../i18n/geo-locale.js';
import { readParams, resolveAttribution, type AttributionParams } from './attribution.js';
import {
  createCheckout,
  createPortal,
  reactivateSubscription,
  type BillingRuntime,
  type PortalFlow,
  trialDaysFor,
} from './checkout.js';
import { effectiveEntitlements } from './entitlements.js';
import { syncSubscriptionGrants } from './entitlements.js';

const APP_NAMES: Record<string, string> = {
  cs2pro: 'CS2 INSIGHTS',
  academy: 'GamePro Academy',
  community: 'Lobby GamePro',
  lobby: 'Lobby GamePro',
};

/**
 * Etiquetas de "Acessos liberados", uma por produto. `bonus_content` fica de fora: é só a chave interna que abre o menu
 * Bônus do GamePro ID, não um acesso da Academy. `community` (catálogo do Passe) e `lobby` são o mesmo produto.
 */
export function accessLabels(
  locale: Locale,
  ents: readonly { app: string; entitlement: string }[],
): string[] {
  const labels = ents
    .filter((e) => e.entitlement !== 'bonus_content')
    .map((e) => {
      const what = e.entitlement === 'all_access' ? bt(locale, 'entAll') : e.entitlement;
      return `${APP_NAMES[e.app] ?? e.app} · ${what}`;
    });
  return [...new Set(labels)];
}

export async function sessionUser(
  provider: Provider,
  db: Db,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<{ user: UserRecord; amr: string[]; loginTs: number } | null> {
  const ctx = provider.createContext(req.raw, reply.raw);
  const session = await provider.Session.get(ctx);
  if (!session.accountId) return null;
  const user = await findUserById(db, session.accountId);
  if (!user || user.status !== 'active') return null;
  await registerViewer(db, user);
  const amr = Array.isArray(session.amr) ? session.amr.filter((v) => typeof v === 'string') : [];
  return { user, amr, loginTs: typeof session.loginTs === 'number' ? session.loginTs : 0 };
}

/** Páginas com formulários que redirecionam para a Stripe (Checkout/Portal): a CSP libera só esses destinos. */
export const STRIPE_FORM_TARGETS = 'https://checkout.stripe.com https://billing.stripe.com';

export function send(reply: FastifyReply, code: number, body: string) {
  const csp = reply.getHeader('content-security-policy');
  if (typeof csp === 'string') {
    reply.header(
      'content-security-policy',
      csp.replace(
        /form-action ([^;]*)/,
        (_m, v: string) => `form-action ${v} ${STRIPE_FORM_TARGETS}`,
      ),
    );
  }
  return reply.code(code).type('text/html').header('cache-control', 'no-store').send(body);
}

/** Mercado escolhido pelo servidor: país de cobrança/perfil → país do IP → EUA (region.ts). */
export async function marketFor(
  db: Db,
  rt: BillingRuntime,
  req: FastifyRequest,
  user?: UserRecord | null,
): Promise<Market> {
  let billingCountry: string | null = null;
  if (user) {
    const [c] = await db.query<{ country: string | null }>(
      `select country from billing_customers where user_id = $1 and link_status = 'linked'
            and livemode = $2 and country is not null order by created_at desc limit 1`,
      [user.id, rt.livemode],
    );
    billingCountry = c?.country ?? null;
  }
  const ref = referenceCountry({
    billingCountry,
    profileCountry: user?.country ?? null,
    ipCountry: visitorCountry(req.raw) ?? null,
  });
  return marketForCountry(ref.country);
}

const priceIdSchema = z.string().regex(/^price_[A-Za-z0-9]+$/);
const subIdSchema = z.string().regex(/^sub_[A-Za-z0-9]+$/);

export function registerSubscriptionAccountRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  rt: BillingRuntime,
  publicPlans: PublicPlans,
): void {
  const issuerOrigin = new URL(rt.issuer).origin;
  const sameOrigin = (req: FastifyRequest) => sameOriginRequest(req, issuerOrigin);
  const localeOf = (req: FastifyRequest, user?: UserRecord | null): Locale => {
    return pageLocale(req, user?.preferred_locale);
  };
  const page = (locale: Locale, content: string) =>
    accountPage({
      locale,
      active: 'subscription',
      title: bt(locale, 'title'),
      content,
      signOutHref: '/oauth/logout?client_id=gamepro-account',
    });
  const tr = (l: Locale, k: BillingKey) => escapeHtml(bt(l, k));

  async function plansHtml(
    user: UserRecord,
    locale: Locale,
    action: string,
    region: Market,
  ): Promise<string> {
    // Pagamento global desligado: nenhum plano à venda aparece (o servidor também recusa o checkout).
    if ((await getPaymentMode(db)) === 'free')
      return `<p class="hint" data-free-mode>${escapeHtml(paymentModeText(locale, 'freeActive'))}</p>`;
    const prices = await sellablePrices(db, rt.livemode);
    if (!prices.length) return `<p class="hint">${tr(locale, 'unavailable')}</p>`;
    // Economia do anual frente a 12 mensalidades do mesmo mercado (mesma moeda e mesmo rótulo na Stripe).
    const market = (p: (typeof prices)[number]) =>
      `${p.stripe_product_id}|${p.currency}|${p.nickname ?? ''}`;
    // Só compara quando o mercado tem exatamente um mensal e um anual (sem rótulo, dois preços na mesma
    // moeda — ex.: USD EUA e USD LATAM — seriam ambíguos e dariam uma economia falsa).
    const count = new Map<string, number>();
    for (const p of prices) {
      const k = `${market(p)}|${p.recurring_interval}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    const monthly = new Map(
      prices
        .filter(
          (p) =>
            p.recurring_interval === 'month' &&
            count.get(`${market(p)}|month`) === 1 &&
            count.get(`${market(p)}|year`) === 1,
        )
        .map((p) => [market(p), p.unit_amount]),
    );
    const saving = (p: (typeof prices)[number]): string => {
      if (p.recurring_interval !== 'year') return '';
      const m = monthly.get(market(p));
      if (!m || m * 12 <= p.unit_amount) return '';
      const pct = Math.round((1 - p.unit_amount / (m * 12)) * 100);
      return pct > 0 ? `<span class="save">${tr(locale, 'save')} ${pct}%</span>` : '';
    };
    const row = (p: (typeof prices)[number]) =>
      `<tr><td>${escapeHtml(p.plan_name)}</td><td>${escapeHtml(p.nickname ?? p.currency.toUpperCase())}</td>
<td>${escapeHtml(formatMoney(p.unit_amount, p.currency, locale))} · ${tr(locale, p.recurring_interval === 'year' ? 'yearly' : 'monthly')}${saving(p)}</td>
<td><form method="post" action="${action}?lang=${encodeURIComponent(locale)}"><input type="hidden" name="price" value="${escapeHtml(p.stripe_price_id)}"><button class="btn" type="submit">${cta}</button></form></td></tr>`;
    const trialDays = await trialDaysFor(db, rt.livemode, { userId: user.id, email: user.email });
    const days = (k: BillingKey) => tr(locale, k).replaceAll('{days}', String(trialDays));
    const cta = trialDays > 0 ? days('trialCta') : tr(locale, 'subscribe');
    const head = `<thead><tr><th>${tr(locale, 'plans')}</th><th>${tr(locale, 'market')}</th><th>${tr(locale, 'amount')}</th><th></th></tr></thead>`;
    const table = (list: typeof prices) =>
      `${trialDays > 0 ? `<div data-trial-terms>${alertBox('success', bt(locale, 'trialTerms').replaceAll('{days}', String(trialDays)))}</div>` : ''}<div class="table-wrap"><table class="data">${head}<tbody>${list.map(row).join('\n')}</tbody></table></div>`;
    // Só os preços do mercado da pessoa (país de cobrança/perfil → IP → EUA; pedido do dono, 22/12/2026).
    // Sem preço nesse mercado, mostra todos para não deixar a página sem plano.
    const mine = prices.filter((p) => p.market === region);
    if (!mine.length) return table(prices);
    return `<div data-market="${escapeHtml(region)}"><h3 class="sub-title">${tr(locale, 'priceForRegion')}</h3>${table(mine)}</div>`;
  }

  const postButton = (
    locale: Locale,
    action: string,
    label: BillingKey,
    cls: string,
    fields: Record<string, string> = {},
  ) =>
    `<form method="post" action="${action}?lang=${encodeURIComponent(locale)}">${Object.entries(
      fields,
    )
      .map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(v)}">`)
      .join('')}<button class="${cls}" type="submit">${tr(locale, label)}</button></form>`;

  async function overview(
    user: UserRecord,
    locale: Locale,
    notice: string | undefined,
    region: Market,
  ): Promise<string> {
    const subs = await db.query<{
      id: string;
      stripe_status: string;
      access_status: string;
      cancel_at_period_end: boolean;
      current_period_end: string | null;
      grace_until: string | null;
      dispute_hold: boolean;
      started_at: string | null;
      created_at: string;
      products: string | null;
      interval: string | null;
      amount: string | null;
      currency: string | null;
      open_invoice: string | null;
    }>(
      `select s.stripe_subscription_id as id, s.stripe_status, s.access_status, s.cancel_at_period_end,
              s.current_period_end, s.grace_until, s.dispute_hold, s.started_at, s.created_at,
              (select string_agg(coalesce(pl.name, p.name, i.stripe_product_id), ', ')
                 from billing_subscription_items i
                 left join gamepro_plan_prices pp on pp.stripe_price_id = i.stripe_price_id and pp.livemode = s.livemode
                 left join gamepro_plans pl on pl.id = pp.plan_id
                 left join billing_products p on p.stripe_product_id = i.stripe_product_id
                where i.stripe_subscription_id = s.stripe_subscription_id) as products,
              (select max(i.recurring_interval) from billing_subscription_items i
                where i.stripe_subscription_id = s.stripe_subscription_id) as interval,
              (select sum(coalesce(i.unit_amount, pr.unit_amount) * i.quantity)
                 from billing_subscription_items i left join billing_prices pr using (stripe_price_id)
                where i.stripe_subscription_id = s.stripe_subscription_id) as amount,
              coalesce(s.currency, (select max(coalesce(i.currency, pr.currency))
                 from billing_subscription_items i left join billing_prices pr using (stripe_price_id)
                where i.stripe_subscription_id = s.stripe_subscription_id)) as currency,
              (select inv.hosted_invoice_url from billing_invoices inv
                where inv.stripe_subscription_id = s.stripe_subscription_id and inv.status = 'open'
                  and inv.hosted_invoice_url is not null
                order by inv.created_at desc limit 1) as open_invoice
         from billing_subscriptions s
         join billing_customers c on c.id = s.customer_id and c.user_id = $1 and c.link_status = 'linked'
        where s.livemode = $2 and s.access_status <> 'none'
        order by (s.access_status = 'ended'), s.created_at desc`,
      [user.id, rt.livemode],
    );
    const canAct = Boolean(rt.stripe);
    const statusLabel = (s: (typeof subs)[number]): string => {
      if (s.dispute_hold) return tr(locale, 'disputeHold');
      if (s.stripe_status === 'trialing' && !s.cancel_at_period_end) return tr(locale, 'stTrial');
      if (s.access_status === 'active' && s.cancel_at_period_end) return tr(locale, 'stCanceling');
      const key: Record<string, BillingKey> = {
        active: 'stActive',
        grace: 'stGrace',
        suspended: 'stSuspended',
        ended: 'stEnded',
        none: 'stNone',
      };
      return tr(locale, key[s.access_status] ?? 'stNone');
    };
    const card = (s: (typeof subs)[number]): string => {
      const date = (v: string | null) => (v ? escapeHtml(formatDate(new Date(v), locale)) : '—');
      const live = s.access_status !== 'ended';
      const canceling = s.cancel_at_period_end && live;
      const rows: [BillingKey, string][] = [
        [
          'status',
          `<span class="badge ${s.access_status === 'active' && !s.dispute_hold && !canceling ? 'badge-ok' : 'badge-warn'}">${statusLabel(s)}</span>`,
        ],
      ];
      if (s.interval) {
        rows.push(['cycle', tr(locale, s.interval === 'year' ? 'yearly' : 'monthly')]);
      }
      if (s.amount !== null && s.currency) {
        rows.push(['amount', escapeHtml(formatMoney(Number(s.amount), s.currency, locale))]);
      }
      if (s.access_status === 'active' && !canceling)
        rows.push(['nextCharge', date(s.current_period_end)]);
      else if (canceling || s.access_status === 'ended')
        rows.push(['ends', date(s.current_period_end)]);
      if (s.access_status === 'grace') rows.push(['graceUntil', date(s.grace_until)]);
      rows.push(['memberSince', date(s.started_at ?? s.created_at)]);

      let alert = '';
      if (s.access_status === 'grace') {
        alert = alertBox('error', `${bt(locale, 'pastDueTitle')}: ${bt(locale, 'pastDueBody')}`);
      } else if (s.access_status === 'suspended' && !s.dispute_hold) {
        alert = alertBox('error', bt(locale, 'suspendedBody'));
      } else if (canceling) {
        alert = alertBox('info', bt(locale, 'cancelingBody'));
      } else if (!live) {
        alert = alertBox('info', bt(locale, 'endedBody'));
      }

      const actions: string[] = [];
      if (canAct && live) {
        const unpaid = s.access_status === 'grace' || s.access_status === 'suspended';
        if (unpaid && s.open_invoice) {
          actions.push(
            `<a class="btn" href="${escapeHtml(s.open_invoice)}" rel="noopener noreferrer" target="_blank">${tr(locale, 'payInvoice')}</a>`,
          );
        }
        if (canceling) {
          actions.push(
            postButton(locale, '/account/subscription/reactivate', 'reactivate', 'btn', {
              subscription: s.id,
            }),
          );
        }
        actions.push(
          postButton(
            locale,
            '/account/subscription/portal',
            'updatePayment',
            unpaid && !s.open_invoice ? 'btn' : 'btn btn-ghost',
            { flow: 'payment_method_update' },
          ),
        );
        if (s.access_status === 'active' && !canceling && !s.dispute_hold) {
          actions.push(
            // Mensal: direto para a confirmação do anual (o portal geral não troca de plano).
            s.interval === 'month'
              ? postButton(locale, '/account/bonus/upgrade', 'changePlan', 'btn btn-ghost')
              : postButton(locale, '/account/subscription/portal', 'changePlan', 'btn btn-ghost', {
                  flow: 'subscription_update',
                  subscription: s.id,
                }),
          );
        }
      }
      const cancel =
        canAct && live && !canceling && ['active', 'trialing', 'past_due'].includes(s.stripe_status)
          ? `<div class="sub-actions">${postButton(locale, '/account/subscription/portal', 'cancelSub', 'btn-link-danger', { flow: 'subscription_cancel', subscription: s.id })}</div><p class="hint">${tr(locale, s.stripe_status === 'trialing' ? 'cancelTrialHint' : 'cancelHint')}</p>`
          : '';
      return `<section class="card-block"><h2>${escapeHtml(s.products ?? s.id)}</h2>
<dl class="kv">${rows.map(([k, v]) => `<dt>${tr(locale, k)}</dt><dd>${v}</dd>`).join('')}</dl>
${alert ? `<div class="sub-alert">${alert}</div>` : ''}
${actions.length ? `<div class="sub-actions">${actions.join('')}</div>` : ''}
${cancel}</section>`;
    };
    const subsHtml = subs.length
      ? subs.map(card).join('\n')
      : `<p class="hint">${tr(locale, 'none')}</p>`;

    const access = accessLabels(locale, await effectiveEntitlements(db, user.id));
    const entsHtml = access.length
      ? `<ul class="chips">${access.map((x) => `<li class="chip">${escapeHtml(x)}</li>`).join('')}</ul>`
      : `<p class="hint">${tr(locale, 'noAccess')}</p>`;

    const invoices = await db.query<{
      created_at: string;
      currency: string;
      amount_paid: string;
      amount_due: string;
      status: string;
      hosted_invoice_url: string | null;
      invoice_pdf: string | null;
    }>(
      `select i.created_at, i.currency, i.amount_paid, i.amount_due, i.status, i.hosted_invoice_url, i.invoice_pdf
         from billing_invoices i join billing_customers c on c.id = i.customer_id
        where c.user_id = $1 and c.link_status = 'linked' and i.livemode = $2 and i.status <> 'draft'
        order by i.created_at desc limit 24`,
      [user.id, rt.livemode],
    );
    const invStatus: Record<string, BillingKey> = {
      paid: 'invPaid',
      open: 'invOpen',
      void: 'invVoid',
      uncollectible: 'invUncollectible',
    };
    const link = (href: string | null, label: BillingKey) =>
      href
        ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">${tr(locale, label)}</a>`
        : '';
    const invHtml = invoices.length
      ? `<div class="table-wrap"><table class="data"><tbody>${invoices
          .map((i) => {
            const st = invStatus[i.status];
            return `<tr><td>${escapeHtml(formatDate(new Date(i.created_at), locale))}</td><td class="num">${escapeHtml(formatMoney(Number(i.amount_paid) || Number(i.amount_due), i.currency, locale))}</td><td>${st ? tr(locale, st) : escapeHtml(i.status)}</td><td>${link(i.hosted_invoice_url, 'invoiceView')} ${link(i.invoice_pdf, 'invoicePdf')}</td></tr>`;
          })
          .join('')}</tbody></table></div>`
      : '';

    const hasCustomer = await db.query(
      `select 1 from billing_customers where user_id = $1 and link_status = 'linked' and livemode = $2`,
      [user.id, rt.livemode],
    );
    const manage =
      hasCustomer.length && canAct
        ? `<div class="sub-actions">${postButton(locale, '/account/subscription/portal', 'portal', 'btn btn-ghost')}</div>`
        : '';
    const anyLive = subs.some((s) => s.access_status !== 'ended');
    const faq = `<section class="card-block"><h2>${tr(locale, 'helpTitle')}</h2><ul class="faq">
<li>${tr(locale, 'helpCancel')}</li><li>${tr(locale, 'helpFail')}</li><li>${tr(locale, 'helpSwitch')}</li><li>${tr(locale, 'helpSecurity')}</li></ul></section>`;
    return `${hudHead(`GamePro ID // ${bt(locale, 'nav')}`, bt(locale, 'title'), undefined, 'BUY ZONE')}
${notice ?? ''}
${await pendingClaimHtml(user, locale)}
${subsHtml}
${manage}
<section class="card-block"><h2>${tr(locale, 'access')}</h2>${entsHtml}</section>
${invHtml ? `<section class="card-block"><h2>${tr(locale, 'invoices')}</h2>${invHtml}</section>` : ''}
${anyLive ? '' : `<section class="card-block"><h2>${tr(locale, 'plans')}</h2>${await plansHtml(user, locale, '/account/subscription/checkout', region)}</section>`}
${faq}`;
  }

  app.get('/account/subscription', async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const locale = localeOf(req, s?.user);
    if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
    const q = (req.query as { checkout?: unknown }).checkout;
    const notice =
      (req.query as { reactivated?: unknown }).reactivated === '1'
        ? alertBox('success', bt(locale, 'reactivated'))
        : q === 'success'
          ? alertBox('success', bt(locale, 'checkoutSuccess'))
          : q === 'trial'
            ? alertBox('success', bt(locale, 'checkoutTrial'))
            : q === 'canceled'
              ? alertBox('error', bt(locale, 'checkoutCanceled'))
              : undefined;
    return send(
      reply,
      200,
      page(locale, await overview(s.user, locale, notice, await marketFor(db, rt, req, s.user))),
    );
  });

  app.post(
    '/account/subscription/checkout',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const price = priceIdSchema.safeParse((req.body as { price?: unknown } | undefined)?.price);
      const result = price.success
        ? await createCheckout(db, rt, {
            userId: s.user.id,
            email: s.user.email,
            priceId: price.data,
            locale,
            ip: req.ip,
            attribution: resolveAttribution({ from: 'id.gamepro.gg' }),
          })
        : ({ ok: false, reason: 'invalid_price' } as const);
      if (result.ok) return reply.redirect(result.url, 303);
      const key: BillingKey =
        result.reason === 'already_subscribed'
          ? 'alreadySubscribed'
          : result.reason === 'invalid_price'
            ? 'invalidPlan'
            : 'unavailable';
      return send(
        reply,
        result.reason === 'invalid_price' ? 400 : 409,
        page(
          locale,
          await overview(
            s.user,
            locale,
            alertBox('error', bt(locale, key)),
            await marketFor(db, rt, req, s.user),
          ),
        ),
      );
    },
  );

  const portalBody = z.object({
    flow: z
      .enum(['home', 'payment_method_update', 'subscription_cancel', 'subscription_update'])
      .optional()
      .default('home'),
    subscription: subIdSchema.optional(),
  });

  app.post(
    '/account/subscription/portal',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const body = portalBody.safeParse(req.body ?? {});
      const fail = async (code: number, key: BillingKey) =>
        send(
          reply,
          code,
          page(
            locale,
            await overview(
              s.user,
              locale,
              alertBox('error', bt(locale, key)),
              await marketFor(db, rt, req, s.user),
            ),
          ),
        );
      if (!body.success) return fail(400, 'actionFailed');
      const { flow, subscription } = body.data;
      const target: PortalFlow | null =
        flow === 'subscription_cancel' || flow === 'subscription_update'
          ? subscription
            ? { type: flow, subscription }
            : null
          : flow === 'payment_method_update'
            ? { type: flow }
            : { type: 'home' };
      if (!target) return fail(400, 'actionFailed');
      let url: string | null;
      try {
        url = await createPortal(db, rt, s.user.id, locale, target);
      } catch (err) {
        req.log.error({ err }, 'billing portal');
        return fail(502, 'actionFailed');
      }
      if (url) return reply.redirect(url, 303);
      return fail(409, 'unavailable');
    },
  );

  app.post(
    '/account/subscription/reactivate',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const id = subIdSchema.safeParse(
        (req.body as { subscription?: unknown } | undefined)?.subscription,
      );
      let result: Awaited<ReturnType<typeof reactivateSubscription>> = 'not_found';
      if (id.success) {
        try {
          result = await reactivateSubscription(db, rt, s.user.id, id.data, req.ip);
        } catch (err) {
          req.log.error({ err }, 'billing reactivate');
          result = 'unavailable';
        }
      }
      if (result === 'ok') {
        return reply.redirect(
          `/account/subscription?reactivated=1&lang=${encodeURIComponent(locale)}`,
          303,
        );
      }
      return send(
        reply,
        result === 'not_found' ? 404 : 409,
        page(
          locale,
          await overview(
            s.user,
            locale,
            alertBox('error', bt(locale, 'actionFailed')),
            await marketFor(db, rt, req, s.user),
          ),
        ),
      );
    },
  );

  // Reivindicação: só o dono do e-mail, logado na conta que recebeu o link, vincula o cliente Stripe.
  /** Assinaturas pendentes com o e-mail VERIFICADO do titular (importação): ele confirma o vínculo. */
  async function pendingClaims(userId: string): Promise<{ id: string }[]> {
    return db.query<{ id: string }>(
      `select c.id from billing_customers c
         join user_emails e on e.email_normalized = c.email_normalized and e.verified_at is not null
        where e.user_id = $1 and c.link_status = 'pending' and c.livemode = $2`,
      [userId, rt.livemode],
    );
  }
  async function pendingClaimHtml(user: UserRecord, locale: Locale): Promise<string> {
    const pending = await pendingClaims(user.id);
    if (!pending.length) return '';
    return `<section class="card-block" data-pending-claim>${alertBox('info', bt(locale, 'claimPendingLead'))}
<form method="post" action="/account/subscription/claim-verified?lang=${encodeURIComponent(locale)}"><button class="btn" type="submit">${tr(locale, 'claimTitle')}</button></form></section>`;
  }

  app.post(
    '/account/subscription/claim-verified',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const s = await sessionUser(provider, db, req, reply);
      if (!s) return reply.redirect('/account/login', 303);
      const locale = localeOf(req, s.user);
      const linked = await db.transaction(async (tx) => {
        const pending = await tx.query<{ id: string }>(
          `select c.id from billing_customers c
             join user_emails e on e.email_normalized = c.email_normalized and e.verified_at is not null
            where e.user_id = $1 and c.link_status = 'pending' and c.livemode = $2 for update of c`,
          [s.user.id, rt.livemode],
        );
        for (const c of pending) {
          await tx.query(
            `update billing_customers set user_id = $2, link_status = 'linked', updated_at = now() where id = $1`,
            [c.id, s.user.id],
          );
          await tx.query(
            `insert into billing_customer_links (customer_id, user_id, method, status, actor_user_id, reason)
             values ($1, $2, 'claim', 'linked', $2, 'titular logado com o e-mail verificado confirmou')`,
            [c.id, s.user.id],
          );
          const subs = await tx.query<{ stripe_subscription_id: string }>(
            'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
            [c.id],
          );
          for (const sub of subs)
            await syncSubscriptionGrants(tx, sub.stripe_subscription_id, 'claim');
          await audit(tx, {
            actorUserId: s.user.id,
            actorType: 'user',
            action: 'billing.claim',
            targetType: 'billing_customer',
            targetId: c.id,
            outcome: 'success',
            ip: req.ip,
            metadata: { method: 'verified_email_session' },
          });
        }
        return pending.length;
      });
      return send(
        reply,
        200,
        page(
          locale,
          await overview(
            s.user,
            locale,
            linked ? alertBox('success', bt(locale, 'claimDone')) : undefined,
            await marketFor(db, rt, req, s.user),
          ),
        ),
      );
    },
  );

  /**
   * "Resolver problema de pagamento" (popup global das plataformas). Abre o Customer Portal do próprio
   * cliente: troca de cartão quando há falha de cobrança, ou a página inicial do portal (faturas em aberto).
   * O retorno vai só para a plataforma cadastrada no Core (client ativo); nunca para um URL da query.
   * Clicar não resolve nada: o acesso volta quando o webhook confirmar o pagamento.
   */
  app.get(
    '/account/billing/resolve',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const q = req.query as { client?: unknown };
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
      const clientId =
        typeof q.client === 'string' && /^[a-z0-9][a-z0-9_-]{2,63}$/.test(q.client)
          ? q.client
          : null;
      const [client] = clientId
        ? await db.query<{ initiate_login_uri: string | null }>(
            `select initiate_login_uri from oauth_clients where client_id = $1 and status = 'active'`,
            [clientId],
          )
        : [];
      let returnTo: string | undefined;
      if (client?.initiate_login_uri?.startsWith('https://')) {
        returnTo = `${new URL(client.initiate_login_uri).origin}/`;
      }
      const notice = await billingNotice(db, s.user.id);
      // Página inicial do portal: mostra a fatura em aberto para pagar e a troca de cartão.
      const url = await createPortal(db, rt, s.user.id, locale, { type: 'home' }, returnTo).catch(
        () => null,
      );
      await audit(db, {
        actorUserId: s.user.id,
        actorType: 'user',
        action: 'billing.notice.resolve_click',
        targetType: 'billing_notice',
        targetId: notice?.subscription ?? 'none',
        outcome: url ? 'success' : 'failure',
        ip: req.ip,
        metadata: { client: clientId, kind: notice?.kind ?? null },
      });
      if (url) return reply.redirect(url, 303);
      return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    },
  );

  app.get('/account/subscription/claim', async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const locale = localeOf(req, s?.user);
    const raw = (req.query as { token?: unknown }).token;
    const token = typeof raw === 'string' ? raw : '';
    if (!s) {
      return send(
        reply,
        200,
        page(
          locale,
          `<div class="panel-head"><h1>${tr(locale, 'claimTitle')}</h1></div>${alertBox('error', bt(locale, 'claimSignIn'))}
<a class="btn" href="/account/login?lang=${encodeURIComponent(locale)}">${tr(locale, 'signInToSubscribe')}</a>`,
        ),
      );
    }
    const peek = await peekToken(db, token, 'billing_claim');
    const invalid = () =>
      send(
        reply,
        400,
        page(
          locale,
          `<div class="panel-head"><h1>${tr(locale, 'claimTitle')}</h1></div>${alertBox('error', bt(locale, 'claimInvalid'))}`,
        ),
      );
    if (!peek || peek.userId !== s.user.id || !peek.context) {
      await audit(db, {
        actorUserId: s.user.id,
        actorType: 'user',
        action: 'billing.claim',
        outcome: 'denied',
        ip: req.ip,
      });
      return invalid();
    }
    const customerId = peek.context;
    const linked = await db.transaction(async (tx) => {
      const userId = await consumeToken(tx, token, 'billing_claim', customerId);
      if (userId !== s.user.id) return false;
      const rows = await tx.query<{ id: string }>(
        `update billing_customers set user_id = $2, link_status = 'linked', updated_at = now()
          where id = $1 and (user_id is null or user_id = $2) returning id`,
        [customerId, s.user.id],
      );
      if (!rows.length) return false;
      await tx.query(
        `insert into billing_customer_links (customer_id, user_id, method, status, actor_user_id, reason)
         values ($1, $2, 'checkout', 'linked', $2, 'reivindicação confirmada pelo dono do e-mail')`,
        [customerId, s.user.id],
      );
      const subs = await tx.query<{ stripe_subscription_id: string }>(
        'select stripe_subscription_id from billing_subscriptions where customer_id = $1',
        [customerId],
      );
      for (const sub of subs) {
        await syncSubscriptionGrants(tx, sub.stripe_subscription_id, 'claim');
      }
      await audit(tx, {
        actorUserId: s.user.id,
        actorType: 'user',
        action: 'billing.claim',
        targetType: 'billing_customer',
        targetId: customerId,
        outcome: 'success',
        ip: req.ip,
      });
      return true;
    });
    if (!linked) return invalid();
    return send(
      reply,
      200,
      page(
        locale,
        await overview(
          s.user,
          locale,
          alertBox('success', bt(locale, 'claimDone')),
          await marketFor(db, rt, req, s.user),
        ),
      ),
    );
  });

  /** Passo da compra no Google Analytics, só com o código de quem aceitou a medição. Nunca atrasa a página. */
  const trackStep = (
    req: FastifyRequest,
    origin: AttributionParams,
    step: 'view_subscribe_page' | 'begin_checkout',
  ) => {
    const { ga } = resolveAttribution(origin);
    if (!ga || !rt.ga) return;
    rt.ga.send(ga, step).catch((err: unknown) => req.log.warn({ err }, 'ga4'));
  };

  // Página pública de assinatura: logado → checkout com o GamePro ID; visitante → checkout por e-mail
  // (o GamePro ID é criado só depois do pagamento confirmado pelo webhook).
  app.get('/subscribe', async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const locale = localeOf(req, s?.user);
    // Com Passe vigente (ativo ou em carência), a conta gerencia tudo no painel. Sem Passe (fim da carência,
    // cancelamento, liberação encerrada), a conta vê os planos aqui e a compra fica nela.
    if (s && (await effectiveEntitlements(db, s.user.id)).length)
      return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    if (s && (await getPaymentMode(db)) === 'free')
      return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    const plans = s
      ? {
          mode: await getPaymentMode(db),
          offers: await planOffers(db, rt.livemode),
          trialDays: await trialDaysFor(db, rt.livemode, {
            userId: s.user.id,
            email: s.user.email,
          }),
        }
      : await publicPlans.get();
    if (plans.mode === 'free') {
      // Modo gratuito: os planos somem; quem chega aqui vai direto ao cadastro (formulário ou FACEIT).
      return reply
        .header('cache-control', 'no-store')
        .redirect(`/register?lang=${encodeURIComponent(locale)}`, 303);
    }
    const origin = readParams(req.query);
    trackStep(req, origin, 'view_subscribe_page');
    // Página pública de planos. A moeda é automática (dono, 01/01/2027): país da conta, ou o do IP para quem
    // não entrou. Sem seletor de região; um ?region= de link antigo é ignorado.
    const market = await marketFor(db, rt, req, s?.user ?? null);
    return send(
      reply,
      200,
      subscribePageHtml({
        locale,
        market,
        offers: plans.offers,
        trialDays: plans.trialDays,
        origin,
        signedInEmail: s?.user.email ?? null,
        phone: isPhone(req.headers),
        cssHref: `/assets/id.css?v=${CSS_VERSION}`,
        jsHref: `/assets/id.js?v=${JS_VERSION}`,
      }),
    );
  });

  app.post(
    '/subscribe',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      const price = priceIdSchema.safeParse((req.body as { price?: unknown } | undefined)?.price);
      if (!price.success) return reply.code(400).send({ error: 'bad_request' });
      const origin = readParams(req.body);
      const result = await createCheckout(db, rt, {
        userId: s?.user.id ?? null,
        email: s?.user.email ?? null,
        priceId: price.data,
        locale,
        ip: req.ip,
        attribution: resolveAttribution(origin),
      });
      if (result.ok) trackStep(req, origin, 'begin_checkout');
      if (result.ok) return reply.redirect(result.url, 303);
      return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    },
  );
}
