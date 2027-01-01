/**
 * /subscribe — página pública de planos do Passe GamePro (Missão 4.0, pedido do dono de 21/12/2026).
 *
 * Os planos ocupam a primeira dobra (100dvh) em desktop e celular, sem menu lateral, nos 5 idiomas detectados.
 * Padrões de conversão aplicados (pesquisa de 21/12): cards de plano lado a lado com um destaque, alternância
 * Mensal/Anual com a economia visível no próprio botão e o Anual selecionado de início, o valor cobrado de
 * fato sempre ao lado do equivalente mensal, um único botão de ação por card e a região do visitante primeiro.
 *
 * Sem JavaScript: a alternância é feita com dois rádios e CSS (a CSP não permite script inline). Os cards
 * saem do Core (planos ativos × preços à venda); um plano novo no Admin aparece aqui como mais um card.
 */
import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import { escapeHtml, languageSelector } from '../interaction/html.js';
import { attributionFields, attributionQuery, type AttributionParams } from './attribution.js';
import { moreLink, subscribeMoreHtml } from './subscribe-more.js';
import { sellablePrices, type SellablePrice } from './catalog.js';
import { MARKETS, marketFromNickname, type Market } from './region.js';

type Key =
  | 'title'
  | 'eyebrow'
  | 'headline'
  | 'lead'
  | 'monthly'
  | 'yearly'
  | 'save'
  | 'perMonth'
  | 'billedYearly'
  | 'billedMonthly'
  | 'cta'
  | 'popular'
  | 'bonus'
  | 'cancel'
  | 'secure'
  | 'account'
  | 'haveAccount'
  | 'region'
  | 'otherRegions'
  | 'empty'
  | 'bestValue'
  | 'feat_cs2pro'
  | 'feat_academy'
  | 'feat_community'
  | 'perYearEq'
  | 'perYear'
  | 'signedInAs'
  | 'trialCta'
  | 'trialMonth'
  | 'trialYear'
  | 'trialCancel'
  | 'trialAccount'
  | 'trialNote'
  | 'trialNew'
  | 'trialTitle'
  | 'trialHead';

const T: Record<Locale, Record<Key, string>> = {
  'pt-BR': {
    title: 'Passe GamePro — planos',
    eyebrow: 'Passe GamePro',
    headline: 'Um passe. Todo o arsenal GamePro.',
    lead: 'Análise das suas demos com IA e cursos da Academy — tudo liberado com uma assinatura.',
    monthly: 'Mensal',
    yearly: 'Anual',
    save: 'economize {pct}%',
    perMonth: '/mês',
    billedYearly: '{amount} cobrados uma vez por ano',
    billedMonthly: 'Cobrado todo mês',
    cta: 'Assinar agora',
    popular: 'Mais escolhido',
    bonus: 'Conteúdo bônus exclusivo',
    cancel: 'Cancele quando quiser',
    secure: 'Pagamento seguro pela Stripe',
    account: 'Seu GamePro ID é criado após o pagamento',
    haveAccount: 'Já tenho GamePro ID — entrar',
    region: 'Preço para {region}',
    otherRegions: 'Outra região',
    empty: 'Nenhum plano à venda no momento.',

    bestValue: 'Melhor valor',
    feat_cs2pro: 'CS2 INSIGHTS — análise das suas demos com IA',
    feat_academy: 'GamePro Academy — todos os cursos',
    feat_community: 'Lobby GamePro',
    perYearEq: 'equivale a {amount}/mês',
    perYear: '/ano',
    signedInAs: 'Conectado como {email}',
    trialNew: 'Novidade no Passe GamePro',
    trialTitle: 'Teste tudo por {days} dias grátis.',
    trialHead: '{days} dias grátis',
    trialCta: 'Testar {days} dias grátis',
    trialMonth: 'depois {amount}/mês',
    trialYear: 'depois {amount}/ano ({eq}/mês)',
    trialCancel: 'Cancele antes do fim do teste e não pague nada',
    trialAccount: 'Seu GamePro ID é criado ao cadastrar o cartão',
    trialNote:
      'Hoje você paga {zero}. Cobrança só após {days} dias, com aviso por e-mail antes. Cancele quando quiser.',
  },
  'pt-PT': {
    title: 'Passe GamePro — planos',
    eyebrow: 'Passe GamePro',
    headline: 'Um passe. Todo o arsenal GamePro.',
    lead: 'Análise das suas demos com IA e cursos da Academy — tudo disponível com uma subscrição.',
    monthly: 'Mensal',
    yearly: 'Anual',
    save: 'poupe {pct}%',
    perMonth: '/mês',
    billedYearly: '{amount} cobrados uma vez por ano',
    billedMonthly: 'Cobrado todos os meses',
    cta: 'Subscrever agora',
    popular: 'Mais escolhido',
    bonus: 'Conteúdo bónus exclusivo',
    cancel: 'Cancele quando quiser',
    secure: 'Pagamento seguro pela Stripe',
    account: 'O seu GamePro ID é criado após o pagamento',
    haveAccount: 'Já tenho GamePro ID — entrar',
    region: 'Preço para {region}',
    otherRegions: 'Outra região',
    empty: 'Nenhum plano à venda neste momento.',

    bestValue: 'Melhor valor',
    feat_cs2pro: 'CS2 INSIGHTS — análise das suas demos com IA',
    feat_academy: 'GamePro Academy — todos os cursos',
    feat_community: 'Lobby GamePro',
    perYearEq: 'equivale a {amount}/mês',
    perYear: '/ano',
    signedInAs: 'Ligado como {email}',
    trialNew: 'Novidade no Passe GamePro',
    trialTitle: 'Experimente tudo durante {days} dias grátis.',
    trialHead: '{days} dias grátis',
    trialCta: 'Testar {days} dias grátis',
    trialMonth: 'depois {amount}/mês',
    trialYear: 'depois {amount}/ano ({eq}/mês)',
    trialCancel: 'Cancele antes do fim do teste e não pague nada',
    trialAccount: 'O seu GamePro ID é criado ao registar o cartão',
    trialNote:
      'Hoje paga {zero}. Cobrança só após {days} dias, com aviso por e-mail antes. Cancele quando quiser.',
  },
  en: {
    title: 'GamePro Pass — plans',
    eyebrow: 'GamePro Pass',
    headline: 'One pass. The whole GamePro arsenal.',
    lead: 'AI analysis of your demos and Academy courses — all unlocked with one subscription.',
    monthly: 'Monthly',
    yearly: 'Yearly',
    save: 'save {pct}%',
    perMonth: '/mo',
    billedYearly: '{amount} billed once a year',
    billedMonthly: 'Billed every month',
    cta: 'Subscribe now',
    popular: 'Most popular',
    bonus: 'Exclusive bonus content',
    cancel: 'Cancel anytime',
    secure: 'Secure payment by Stripe',
    account: 'Your GamePro ID is created after payment',
    haveAccount: 'I already have a GamePro ID — sign in',
    region: 'Price for {region}',
    otherRegions: 'Other region',
    empty: 'No plans on sale right now.',

    bestValue: 'Best value',
    feat_cs2pro: 'CS2 INSIGHTS — AI analysis of your demos',
    feat_academy: 'GamePro Academy — every course',
    feat_community: 'Lobby GamePro',
    perYearEq: 'that’s {amount}/mo',
    perYear: '/year',
    signedInAs: 'Signed in as {email}',
    trialNew: 'New on the GamePro Pass',
    trialTitle: 'Try everything free for {days} days.',
    trialHead: '{days} days free',
    trialCta: 'Try {days} days free',
    trialMonth: 'then {amount}/mo',
    trialYear: 'then {amount}/year ({eq}/mo)',
    trialCancel: 'Cancel before the trial ends and pay nothing',
    trialAccount: 'Your GamePro ID is created when you add your card',
    trialNote:
      'You pay {zero} today. Charged only after {days} days, and we email you first. Cancel anytime.',
  },
  es: {
    title: 'Pase GamePro — planes',
    eyebrow: 'Pase GamePro',
    headline: 'Un pase. Todo el arsenal GamePro.',
    lead: 'Análisis de tus demos con IA y cursos de la Academy — todo desbloqueado con una suscripción.',
    monthly: 'Mensual',
    yearly: 'Anual',
    save: 'ahorra {pct}%',
    perMonth: '/mes',
    billedYearly: '{amount} cobrados una vez al año',
    billedMonthly: 'Cobrado cada mes',
    cta: 'Suscribirme',
    popular: 'Más elegido',
    bonus: 'Contenido extra exclusivo',
    cancel: 'Cancela cuando quieras',
    secure: 'Pago seguro con Stripe',
    account: 'Tu GamePro ID se crea después del pago',
    haveAccount: 'Ya tengo GamePro ID — entrar',
    region: 'Precio para {region}',
    otherRegions: 'Otra región',
    empty: 'No hay planes a la venta ahora.',

    bestValue: 'Mejor valor',
    feat_cs2pro: 'CS2 INSIGHTS — análisis de tus demos con IA',
    feat_academy: 'GamePro Academy — todos los cursos',
    feat_community: 'Lobby GamePro',
    perYearEq: 'equivale a {amount}/mes',
    perYear: '/año',
    signedInAs: 'Conectado como {email}',
    trialNew: 'Novedad en el Pase GamePro',
    trialTitle: 'Prueba todo {days} días gratis.',
    trialHead: '{days} días gratis',
    trialCta: 'Probar {days} días gratis',
    trialMonth: 'después {amount}/mes',
    trialYear: 'después {amount}/año ({eq}/mes)',
    trialCancel: 'Cancela antes del final de la prueba y no pagues nada',
    trialAccount: 'Tu GamePro ID se crea al registrar la tarjeta',
    trialNote:
      'Hoy pagas {zero}. El cobro es solo tras {days} días, con aviso por correo antes. Cancela cuando quieras.',
  },
  fr: {
    title: 'Pass GamePro — formules',
    eyebrow: 'Pass GamePro',
    headline: 'Un pass. Tout l’arsenal GamePro.',
    lead: 'Analyse IA de vos démos et cours de l’Academy — tout débloqué avec un seul abonnement.',
    monthly: 'Mensuel',
    yearly: 'Annuel',
    save: '−{pct} %',
    perMonth: '/mois',
    billedYearly: '{amount} facturés une fois par an',
    billedMonthly: 'Facturé chaque mois',
    cta: 'Je m’abonne',
    popular: 'Le plus choisi',
    bonus: 'Contenu bonus exclusif',
    cancel: 'Résiliable à tout moment',
    secure: 'Paiement sécurisé par Stripe',
    account: 'Votre GamePro ID est créé après le paiement',
    haveAccount: 'J’ai déjà un GamePro ID — me connecter',
    region: 'Prix pour {region}',
    otherRegions: 'Autre région',
    empty: 'Aucune formule en vente pour le moment.',

    bestValue: 'Meilleure offre',
    feat_cs2pro: 'CS2 INSIGHTS — analyse IA de vos démos',
    feat_academy: 'GamePro Academy — tous les cours',
    feat_community: 'Lobby GamePro',
    perYearEq: 'soit {amount}/mois',
    perYear: '/an',
    signedInAs: 'Connecté en tant que {email}',
    trialNew: 'Nouveau sur le Pass GamePro',
    trialTitle: 'Essayez tout gratuitement pendant {days} jours.',
    trialHead: '{days} jours gratuits',
    trialCta: 'Essayer {days} jours gratuits',
    trialMonth: 'puis {amount}/mois',
    trialYear: 'puis {amount}/an ({eq}/mois)',
    trialCancel: 'Résiliez avant la fin de l’essai et ne payez rien',
    trialAccount: 'Votre GamePro ID est créé à l’enregistrement de la carte',
    trialNote:
      'Aujourd’hui : {zero}. Débit après {days} jours seulement, avec un e-mail avant. Résiliable à tout moment.',
  },
};

const REGION: Record<Market, Record<'pt' | 'en' | 'es' | 'fr', string>> = {
  BR: { pt: 'Brasil', en: 'Brazil', es: 'Brasil', fr: 'Brésil' },
  EU: { pt: 'Europa', en: 'Europe', es: 'Europa', fr: 'Europe' },
  GB: { pt: 'Reino Unido', en: 'United Kingdom', es: 'Reino Unido', fr: 'Royaume-Uni' },
  US: { pt: 'Estados Unidos', en: 'United States', es: 'Estados Unidos', fr: 'États-Unis' },
  LATAM: { pt: 'América Latina', en: 'Latin America', es: 'América Latina', fr: 'Amérique latine' },
  MX: { pt: 'México', en: 'Mexico', es: 'México', fr: 'Mexique' },
  AU: { pt: 'Austrália', en: 'Australia', es: 'Australia', fr: 'Australie' },
};

const FEAT_KEY: Record<string, Key> = {
  cs2pro: 'feat_cs2pro',
  academy: 'feat_academy',
  community: 'feat_community',
};

export function subscribeText(locale: Locale, key: Key, vars: Record<string, string> = {}): string {
  return T[locale][key].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

const regionName = (m: Market, locale: Locale) =>
  REGION[m][locale.startsWith('pt') ? 'pt' : (locale as 'en' | 'es' | 'fr')];

function money(cents: number, currency: string, locale: Locale): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** Moeda de um só mercado (USD fica de fora: é EUA e LATAM). */
const BY_CURRENCY: Record<string, Market> = {
  brl: 'BR',
  eur: 'EU',
  gbp: 'GB',
  mxn: 'MX',
  aud: 'AU',
};

export interface PlanOffer {
  slug: string;
  name: string;
  market: Market;
  month: SellablePrice | null;
  year: SellablePrice | null;
  apps: string[];
  yearBonus: boolean;
}

/** Ofertas por plano para um mercado (só preços à venda, de planos ativos). Exportado para teste. */
export async function planOffers(db: Db, livemode: boolean): Promise<PlanOffer[]> {
  const prices = await sellablePrices(db, livemode);
  const perks = await db.query<{
    slug: string;
    app_key: string;
    recurring_interval: string | null;
  }>(
    `select p.slug, e.app_key, e.recurring_interval from gamepro_plan_entitlements e
       join gamepro_plans p on p.id = e.plan_id and p.status = 'active'
       join billing_applications a on a.app_key = e.app_key and a.active
      where e.active`,
  );
  const offers = new Map<string, PlanOffer>();
  for (const pr of prices) {
    // Mercado explícito do preço; sem ele, o rótulo da Stripe (ex.: "Euro / Europa") ou a moeda de um só
    // mercado. USD sem mercado nem rótulo não aparece aqui (seria ambíguo: EUA ou LATAM).
    const mk =
      pr.market ??
      marketFromNickname(pr.nickname) ??
      BY_CURRENCY[pr.currency.toLowerCase()] ??
      null;
    if (!pr.plan_slug || !mk) continue;
    const key = `${pr.plan_slug}|${mk}`;
    const o = offers.get(key) ?? {
      slug: pr.plan_slug,
      name: pr.plan_name ?? pr.product_name,
      market: mk,
      month: null,
      year: null,
      apps: [
        ...new Set(
          perks
            .filter((x) => x.slug === pr.plan_slug && !x.recurring_interval)
            .map((x) => x.app_key),
        ),
      ],
      yearBonus: perks.some((x) => x.slug === pr.plan_slug && x.recurring_interval === 'year'),
    };
    if (pr.recurring_interval === 'month' && !o.month) o.month = pr;
    if (pr.recurring_interval === 'year' && !o.year) o.year = pr;
    offers.set(key, o);
  }
  return [...offers.values()];
}

export function savingsPct(o: PlanOffer): number {
  if (!o.month || !o.year || o.month.currency !== o.year.currency) return 0;
  const full = o.month.unit_amount * 12;
  return full > o.year.unit_amount ? Math.round(((full - o.year.unit_amount) / full) * 100) : 0;
}

const check =
  '<svg viewBox="0 0 20 20" aria-hidden="true" class="pp-ic"><path d="M4 10.5l3.5 3.5L16 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const cross =
  '<svg viewBox="0 0 20 20" aria-hidden="true" class="pp-ic pp-ic-x"><path d="M6 6l8 8M14 6l-8 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

const APP_ORDER = ['cs2pro', 'academy', 'community'];

function features(o: PlanOffer, locale: Locale, bonus: 'on' | 'off' | 'year-only'): string {
  const tx = (k: Key) => escapeHtml(subscribeText(locale, k));
  const apps = [...o.apps].sort((x, y) => APP_ORDER.indexOf(x) - APP_ORDER.indexOf(y));
  const items = apps.map(
    (a) => `<li>${check}<span>${FEAT_KEY[a] ? tx(FEAT_KEY[a]) : escapeHtml(a)}</span></li>`,
  );
  if (o.yearBonus) {
    if (bonus === 'on') items.push(`<li class="pp-bonus">${check}<span>${tx('bonus')}</span></li>`);
    else if (bonus === 'off')
      items.push(`<li class="pp-off">${cross}<span>${tx('bonus')}</span></li>`);
    else items.push(`<li class="pp-bonus pp-y">${check}<span>${tx('bonus')}</span></li>`);
  }
  return `<ul class="pp-feats">${items.join('')}</ul>`;
}

/** O que muda na página por pessoa: teste oferecido e origem da visita. */
interface Offer {
  trialDays: number;
  origin: AttributionParams;
}

function buy(p: SellablePrice, locale: Locale, offer: Offer): string {
  const label =
    offer.trialDays > 0
      ? subscribeText(locale, 'trialCta', { days: String(offer.trialDays) })
      : subscribeText(locale, 'cta');
  return `<form method="post" action="/subscribe"><input type="hidden" name="price" value="${escapeHtml(p.stripe_price_id)}">${attributionFields(offer.origin)}<button class="pp-cta" type="submit" data-plan-cta="${escapeHtml(p.recurring_interval)}">${escapeHtml(label)}</button></form>`;
}

/** Preço do card. Com teste grátis, a oferta vem grande e o valor cobrado depois fica logo abaixo. */
function priceMonth(p: SellablePrice, locale: Locale, trialDays: number): string {
  const tx = (k: Key, v: Record<string, string> = {}) => escapeHtml(subscribeText(locale, k, v));
  const amount = money(p.unit_amount, p.currency, locale);
  if (trialDays > 0)
    return `<div class="pp-price"><span class="pp-amount pp-free">${tx('trialHead', { days: String(trialDays) })}</span></div><p class="pp-billed pp-then">${tx('trialMonth', { amount })}</p>`;
  return `<div class="pp-price"><span class="pp-amount">${escapeHtml(amount)}</span><span class="pp-per">${tx('perMonth')}</span></div><p class="pp-billed">${tx('billedMonthly')}</p>`;
}

function priceYear(p: SellablePrice, locale: Locale, pct: number, trialDays: number): string {
  const tx = (k: Key, v: Record<string, string> = {}) => escapeHtml(subscribeText(locale, k, v));
  const amount = money(p.unit_amount, p.currency, locale);
  const eq = money(Math.round(p.unit_amount / 12), p.currency, locale);
  const save = pct ? `<span class="pp-save">${tx('save', { pct: String(pct) })}</span>` : '';
  if (trialDays > 0)
    return `<div class="pp-price"><span class="pp-amount pp-free">${tx('trialHead', { days: String(trialDays) })}</span></div><p class="pp-billed pp-then">${tx('trialYear', { amount, eq })}</p>`;
  return `<div class="pp-price"><span class="pp-amount">${escapeHtml(amount)}</span><span class="pp-per">${tx('perYear')}</span>${save}</div><p class="pp-billed">${tx('perYearEq', { amount: eq })}</p>`;
}

/** Um plano só (o Passe hoje): dois cards lado a lado, Mensal e Anual; o alternador escolhe o destacado. */
function intervalCards(
  o: PlanOffer & { month: SellablePrice; year: SellablePrice },
  locale: Locale,
  offer: Offer,
): string {
  const tx = (k: Key) => escapeHtml(subscribeText(locale, k));
  const pct = savingsPct(o);
  return `<article class="pp-card pp-card-m" data-plan="${escapeHtml(o.slug)}" data-interval="month">
  <span class="pp-kicker">${tx('monthly')}</span>
  <h2 class="pp-name">${escapeHtml(o.name)}</h2>
  ${priceMonth(o.month, locale, offer.trialDays)}
  ${features(o, locale, 'off')}
  ${buy(o.month, locale, offer)}
</article><article class="pp-card pp-card-y" data-plan="${escapeHtml(o.slug)}" data-interval="year">
  <span class="pp-badge">${tx('bestValue')}</span>
  <span class="pp-kicker">${tx('yearly')}</span>
  <h2 class="pp-name">${escapeHtml(o.name)}</h2>
  ${priceYear(o.year, locale, pct, offer.trialDays)}
  ${features(o, locale, 'on')}
  ${buy(o.year, locale, offer)}
</article>`;
}

/** Vários planos: um card por plano; o alternador troca o preço mostrado (mensal/anual). */
function planCard(o: PlanOffer, locale: Locale, featured: boolean, offer: Offer): string {
  const tx = (k: Key) => escapeHtml(subscribeText(locale, k));
  const pct = savingsPct(o);
  const m = o.month
    ? `<div class="pp-m">${priceMonth(o.month, locale, offer.trialDays)}</div>`
    : '';
  const y = o.year
    ? `<div class="pp-y">${priceYear(o.year, locale, pct, offer.trialDays)}</div>`
    : '';
  return `<article class="pp-card pp-plan${featured ? ' pp-featured' : ''}" data-plan="${escapeHtml(o.slug)}">
  ${featured ? `<span class="pp-badge">${tx('popular')}</span>` : ''}
  <h2 class="pp-name">${escapeHtml(o.name)}</h2>
  ${m}${y}
  ${features(o, locale, 'year-only')}
  ${o.month ? `<div class="pp-m">${buy(o.month, locale, offer)}</div>` : ''}${o.year ? `<div class="pp-y">${buy(o.year, locale, offer)}</div>` : ''}
</article>`;
}

/** O pedido veio de um celular? Só decide qual plano nasce marcado; na dúvida, computador (Anual). */
export function isPhone(headers: Record<string, unknown>): boolean {
  return (
    headers['sec-ch-ua-mobile'] === '?1' || /Mobi|iPhone/i.test(String(headers['user-agent'] ?? ''))
  );
}

/** HTML da página (documento completo, CSS no /assets/id.css). */
export function subscribePageHtml(opts: {
  locale: Locale;
  market: Market;
  offers: PlanOffer[];
  cssHref: string;
  jsHref: string;
  /** Conta do GamePro ID já conectada (sem Passe vigente): a compra fica nela; some o botão de entrar. */
  signedInEmail?: string | null;
  /** Celular (pelo navegador): o Mensal vem marcado, já no HTML, sem piscar. O id.js acerta pela largura real. */
  phone?: boolean;
  /** Dias de teste grátis para esta pessoa (0 = sem teste). */
  trialDays?: number;
  /** De onde a visita veio; segue no formulário até o checkout. */
  origin?: AttributionParams;
}): string {
  const offer: Offer = { trialDays: opts.trialDays ?? 0, origin: opts.origin ?? {} };
  const trial = offer.trialDays > 0;
  const { locale } = opts;
  const tx = (k: Key, v: Record<string, string> = {}) => escapeHtml(subscribeText(locale, k, v));
  const lang = encodeURIComponent(locale);
  const markets = [...new Set(opts.offers.map((o) => o.market))];
  const market = markets.includes(opts.market) ? opts.market : (markets[0] ?? opts.market);
  const local = opts.offers.filter((o) => o.market === market);
  const maxPct = Math.max(0, ...local.map(savingsPct));
  const only = local.length === 1 ? local[0] : undefined;
  const pair = only?.month && only.year ? { ...only, month: only.month, year: only.year } : null;
  const single = pair !== null;
  const cards = !local.length
    ? `<p class="pp-empty">${tx('empty')}</p>`
    : pair
      ? intervalCards(pair, locale, offer)
      : local
          .map((o, i) => planCard(o, locale, i === Math.min(1, local.length - 1), offer))
          .join('');
  const nCards = single ? 2 : Math.min(local.length, 3);
  const others = MARKETS.filter((m) => m !== market && markets.includes(m))
    .map(
      (m) =>
        `<a href="/subscribe?lang=${lang}&amp;region=${m}${escapeHtml(attributionQuery(offer.origin))}">${escapeHtml(regionName(m, locale))}</a>`,
    )
    .join('');
  const currency = local[0]?.month?.currency ?? local[0]?.year?.currency;
  const note =
    trial && currency
      ? `<p class="pp-note" data-trial="${offer.trialDays}">${tx('trialNote', { days: String(offer.trialDays), zero: money(0, currency, locale) })}</p>`
      : '';
  // Entrar: no computador fica no texto à esquerda; no celular, embaixo dos planos (CSS mostra só um).
  const access = (cls: string) =>
    opts.signedInEmail
      ? `<p class="pp-signed ${cls}" data-signed-in>${tx('signedInAs', { email: opts.signedInEmail })}</p>`
      : `<a class="pp-login ${cls}" href="/account/login?lang=${lang}">${tx('haveAccount')}</a>`;
  return `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0f14">
<title>${tx('title')}</title>
<link rel="preload" href="/assets/fonts/chakra-petch-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${escapeHtml(opts.cssHref)}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<script src="${escapeHtml(opts.jsHref)}" defer></script>
</head>
<body class="pp-body">
<div class="pp-bg" aria-hidden="true"><span class="pp-glow"></span><span class="pp-grid"></span></div>
<div class="pp-fold">
<header class="pp-top">
  <a class="brand" href="/?lang=${lang}" aria-label="GamePro HUB ID"><img class="brand-logo" src="/assets/brand/gamepro-logo.png" alt="" width="130" height="28"></a>
  ${languageSelector(locale)}
</header>
<main id="main" class="pp-main" data-subscribe-page>
  <section class="pp-hero">
    <span class="pp-eyebrow${trial ? ' pp-new' : ''}">${tx(trial ? 'trialNew' : 'eyebrow')}</span>
    <h1 class="pp-h1">${trial ? tx('trialTitle', { days: String(offer.trialDays) }) : tx('headline')}</h1>
    <p class="pp-lead">${tx('lead')}</p>
    <ul class="pp-trust">
      <li>${check}<span>${tx(trial ? 'trialCancel' : 'cancel')}</span></li>
      <li>${check}<span>${tx('secure')}</span></li>
      ${opts.signedInEmail ? '' : `<li>${check}<span>${tx(trial ? 'trialAccount' : 'account')}</span></li>`}
    </ul>
    <div class="pp-links pp-wide">${access('pp-wide')}${moreLink(locale)}</div>
  </section>
  <section class="pp-offer" aria-label="${tx('eyebrow')}" data-market="${market}">
    <input class="pp-radio" type="radio" name="bill" id="bill-y" autocomplete="off"${opts.phone ? '' : ' checked'}>
    <input class="pp-radio" type="radio" name="bill" id="bill-m" autocomplete="off"${opts.phone ? ' checked' : ''}>
    <div class="pp-toggle" role="group">
      <label for="bill-m">${tx('monthly')}</label>
      <label for="bill-y">${tx('yearly')}${maxPct ? ` <span class="pp-toggle-save">${tx('save', { pct: String(maxPct) })}</span>` : ''}</label>
    </div>
    <div class="pp-cards pp-n${nCards}${single ? ' pp-intervals' : ''}">${cards}</div>
    ${note}
    <div class="pp-region">
      <span>${tx('region', { region: regionName(market, locale) })}</span>
      ${others ? `<details class="pp-regions"><summary>${tx('otherRegions')}</summary><div class="pp-region-list">${others}</div></details>` : ''}
    </div>
    ${access('pp-narrow')}
    <span class="pp-narrow">${moreLink(locale)}</span>
  </section>
</main>
</div>
${subscribeMoreHtml(locale, offer.trialDays)}
</body>
</html>`;
}
