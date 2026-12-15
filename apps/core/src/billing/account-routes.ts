import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type Provider from 'oidc-provider';
import { z } from 'zod';
import type { Db } from '../db/db.js';
import { bt, type BillingKey } from '../i18n/billing-messages.js';
import { resolveLocale } from '../i18n/messages.js';
import { consumeToken, peekToken } from '../identity/tokens.js';
import { findUserById, type Locale, type UserRecord } from '../identity/users.js';
import { accountPage, alertBox, escapeHtml } from '../interaction/html.js';
import { audit } from '../lib/audit.js';
import { sameOriginRequest } from '../lib/same-origin.js';
import { formatMoney } from '../mail/billing-templates.js';
import { formatDate } from '../mail/templates.js';
import { sellablePrices } from './catalog.js';
import { createCheckout, createPortal, type BillingRuntime } from './checkout.js';
import { effectiveEntitlements } from './entitlements.js';
import { syncSubscriptionGrants } from './entitlements.js';

const APP_NAMES: Record<string, string> = {
  cs2pro: 'CS2 PRO',
  academy: 'GamePro Academy',
  community: 'GamePro Community',
};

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
  const amr = Array.isArray(session.amr) ? session.amr.filter((v) => typeof v === 'string') : [];
  return { user, amr, loginTs: typeof session.loginTs === 'number' ? session.loginTs : 0 };
}

/** Páginas com formulários que redirecionam para a Stripe (Checkout/Portal): a CSP libera só esses destinos. */
export const STRIPE_FORM_TARGETS = 'https://checkout.stripe.com https://billing.stripe.com';

function send(reply: FastifyReply, code: number, body: string) {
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

const priceIdSchema = z.string().regex(/^price_[A-Za-z0-9]+$/);

export function registerSubscriptionAccountRoutes(
  app: FastifyInstance,
  provider: Provider,
  db: Db,
  rt: BillingRuntime,
): void {
  const issuerOrigin = new URL(rt.issuer).origin;
  const sameOrigin = (req: FastifyRequest) => sameOriginRequest(req, issuerOrigin);
  const localeOf = (req: FastifyRequest, user?: UserRecord | null): Locale => {
    const q = (req.query as { lang?: unknown } | undefined)?.lang;
    return resolveLocale(
      typeof q === 'string' ? q : undefined,
      user?.preferred_locale,
      req.headers['accept-language'],
    );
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

  async function plansHtml(locale: Locale, action: string): Promise<string> {
    const prices = await sellablePrices(db, rt.livemode);
    if (!prices.length) return `<p class="hint">${tr(locale, 'unavailable')}</p>`;
    const rows = prices
      .map(
        (
          p,
        ) => `<tr><td>${escapeHtml(p.product_name)}</td><td>${escapeHtml(p.currency.toUpperCase())}</td>
<td>${escapeHtml(formatMoney(p.unit_amount, p.currency, locale))} · ${tr(locale, p.recurring_interval === 'year' ? 'yearly' : 'monthly')}</td>
<td><form method="post" action="${action}?lang=${encodeURIComponent(locale)}"><input type="hidden" name="price" value="${escapeHtml(p.stripe_price_id)}"><button class="btn" type="submit">${tr(locale, 'subscribe')}</button></form></td></tr>`,
      )
      .join('\n');
    return `<div class="table-wrap"><table class="data"><thead><tr><th>${tr(locale, 'plans')}</th><th>${tr(locale, 'currency')}</th><th>${tr(locale, 'amount')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  async function overview(user: UserRecord, locale: Locale, notice?: string): Promise<string> {
    const subs = await db.query<{
      id: string;
      access_status: string;
      cancel_at_period_end: boolean;
      current_period_end: string | null;
      grace_until: string | null;
      dispute_hold: boolean;
      products: string | null;
    }>(
      `select s.stripe_subscription_id as id, s.access_status, s.cancel_at_period_end, s.current_period_end,
              s.grace_until, s.dispute_hold,
              (select string_agg(coalesce(p.name, i.stripe_product_id), ', ')
                 from billing_subscription_items i left join billing_products p using (stripe_product_id)
                where i.stripe_subscription_id = s.stripe_subscription_id) as products
         from billing_subscriptions s
         join billing_customers c on c.id = s.customer_id and c.user_id = $1 and c.link_status = 'linked'
        where s.livemode = $2
        order by s.created_at desc`,
      [user.id, rt.livemode],
    );
    const statusLabel = (s: (typeof subs)[number]): string => {
      if (s.dispute_hold) return tr(locale, 'disputeHold');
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
    const subsHtml = subs.length
      ? subs
          .map((s) => {
            const end = s.current_period_end
              ? formatDate(new Date(s.current_period_end), locale)
              : '—';
            const dateLabel =
              s.cancel_at_period_end || s.access_status === 'ended' ? 'ends' : 'renews';
            const grace =
              s.access_status === 'grace' && s.grace_until
                ? `<dt>${tr(locale, 'graceUntil')}</dt><dd>${escapeHtml(formatDate(new Date(s.grace_until), locale))}</dd>`
                : '';
            return `<section class="card-block"><h2>${escapeHtml(s.products ?? s.id)}</h2>
<dl class="kv"><dt>${tr(locale, 'status')}</dt><dd><span class="badge ${s.access_status === 'active' && !s.dispute_hold ? 'badge-ok' : 'badge-warn'}">${statusLabel(s)}</span></dd>
<dt>${tr(locale, dateLabel)}</dt><dd>${escapeHtml(end)}</dd>${grace}</dl></section>`;
          })
          .join('\n')
      : `<p class="hint">${tr(locale, 'none')}</p>`;

    const ents = await effectiveEntitlements(db, user.id);
    const entsHtml = ents.length
      ? `<ul class="chips">${ents.map((e) => `<li class="chip">${escapeHtml(APP_NAMES[e.app] ?? e.app)}</li>`).join('')}</ul>`
      : `<p class="hint">${tr(locale, 'noAccess')}</p>`;

    const invoices = await db.query<{
      created_at: string;
      currency: string;
      amount_paid: string;
      amount_due: string;
      status: string;
      hosted_invoice_url: string | null;
    }>(
      `select i.created_at, i.currency, i.amount_paid, i.amount_due, i.status, i.hosted_invoice_url
         from billing_invoices i join billing_customers c on c.id = i.customer_id
        where c.user_id = $1 and c.link_status = 'linked' and i.livemode = $2 and i.status <> 'draft'
        order by i.created_at desc limit 24`,
      [user.id, rt.livemode],
    );
    const invHtml = invoices.length
      ? `<div class="table-wrap"><table class="data"><tbody>${invoices
          .map(
            (i) =>
              `<tr><td>${escapeHtml(formatDate(new Date(i.created_at), locale))}</td><td>${escapeHtml(formatMoney(Number(i.amount_paid) || Number(i.amount_due), i.currency, locale))}</td><td>${escapeHtml(i.status)}</td><td>${i.hosted_invoice_url ? `<a href="${escapeHtml(i.hosted_invoice_url)}" rel="noopener noreferrer" target="_blank">${tr(locale, 'invoiceView')}</a>` : ''}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : '';

    const hasCustomer = await db.query(
      `select 1 from billing_customers where user_id = $1 and link_status = 'linked' and livemode = $2`,
      [user.id, rt.livemode],
    );
    const manage =
      hasCustomer.length && rt.stripe
        ? `<form method="post" action="/account/subscription/portal?lang=${encodeURIComponent(locale)}"><button class="btn btn-ghost" type="submit">${tr(locale, 'manage')}</button></form>`
        : '';
    const anyActive = subs.some((s) => s.access_status !== 'ended');
    return `<div class="panel-head"><span class="eyebrow">GamePro ID</span><h1>${tr(locale, 'title')}</h1></div>
${notice ?? ''}
${subsHtml}
${manage}
<section class="card-block"><h2>${tr(locale, 'access')}</h2>${entsHtml}</section>
${invHtml ? `<section class="card-block"><h2>${tr(locale, 'invoices')}</h2>${invHtml}</section>` : ''}
${anyActive ? '' : `<section class="card-block"><h2>${tr(locale, 'plans')}</h2>${await plansHtml(locale, '/account/subscription/checkout')}</section>`}`;
  }

  app.get('/account/subscription', async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const locale = localeOf(req, s?.user);
    if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
    const q = (req.query as { checkout?: unknown }).checkout;
    const notice =
      q === 'success'
        ? alertBox('success', bt(locale, 'checkoutSuccess'))
        : q === 'canceled'
          ? alertBox('error', bt(locale, 'checkoutCanceled'))
          : undefined;
    return send(reply, 200, page(locale, await overview(s.user, locale, notice)));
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
        page(locale, await overview(s.user, locale, alertBox('error', bt(locale, key)))),
      );
    },
  );

  app.post(
    '/account/subscription/portal',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const s = await sessionUser(provider, db, req, reply);
      const locale = localeOf(req, s?.user);
      if (!s) return reply.redirect(`/account/login?lang=${encodeURIComponent(locale)}`, 303);
      if (!sameOrigin(req)) return reply.code(403).send({ error: 'forbidden' });
      const url = await createPortal(db, rt, s.user.id, locale);
      if (url) return reply.redirect(url, 303);
      return send(
        reply,
        409,
        page(locale, await overview(s.user, locale, alertBox('error', bt(locale, 'unavailable')))),
      );
    },
  );

  // Reivindicação: só o dono do e-mail, logado na conta que recebeu o link, vincula o cliente Stripe.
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
      page(locale, await overview(s.user, locale, alertBox('success', bt(locale, 'claimDone')))),
    );
  });

  // Página pública de assinatura: logado → checkout com o GamePro ID; visitante → checkout por e-mail
  // (o GamePro ID é criado só depois do pagamento confirmado pelo webhook).
  app.get('/subscribe', async (req, reply) => {
    const s = await sessionUser(provider, db, req, reply);
    const locale = localeOf(req, s?.user);
    if (s) return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    const body = `<div class="panel-head"><span class="eyebrow">GamePro</span><h1>${tr(locale, 'plans')}</h1></div>
<p class="hint">${tr(locale, 'guestLead')}</p>
${await plansHtml(locale, '/subscribe')}
<a class="btn btn-ghost" href="/account/login?lang=${encodeURIComponent(locale)}">${tr(locale, 'signInToSubscribe')}</a>`;
    return send(reply, 200, page(locale, body));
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
      const result = await createCheckout(db, rt, {
        userId: s?.user.id ?? null,
        email: s?.user.email ?? null,
        priceId: price.data,
        locale,
        ip: req.ip,
      });
      if (result.ok) return reply.redirect(result.url, 303);
      return reply.redirect(`/account/subscription?lang=${encodeURIComponent(locale)}`, 303);
    },
  );
}
