/**
 * Origem da venda (medição de vendas, 01/01/2027): de que canal a pessoa veio até os planos.
 *
 * Nada é guardado no navegador: a origem chega no endereço de `/subscribe`, segue num campo oculto do formulário e
 * vai para a metadata da Stripe, que a devolve no webhook. Não há cookie nem dado pessoal. O par `gp_ga` (código
 * anônimo do Google Analytics) só vem no link de quem aceitou a medição no gamepro.gg.
 */
import type { Db } from '../db/db.js';
import { escapeHtml } from '../interaction/html.js';

export interface Attribution {
  source: string;
  medium: string;
  campaign?: string;
  page?: string;
  cta?: string;
  ga?: { clientId: string; sessionId?: string };
}

/** Parâmetros aceitos no endereço e repetidos no formulário. */
const PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'gp_src',
  'gp_med',
  'gp_cmp',
  'gp_ref',
  'gp_ga',
  'from',
] as const;
type Param = (typeof PARAMS)[number];
export type AttributionParams = Partial<Record<Param, string>>;

/** Nosso próprio site: diz a página e o botão, não o canal. */
const OWN_SITE = 'gamepro_hub';

/** Só letras, números e pontuação simples, até 80 caracteres; o resto é descartado. */
export function readParams(input: unknown): AttributionParams {
  const out: AttributionParams = {};
  if (!input || typeof input !== 'object') return out;
  const q = input as Record<string, unknown>;
  for (const k of PARAMS) {
    const v = q[k];
    if (typeof v !== 'string') continue;
    const clean = v
      .normalize('NFC')
      .replace(/[^\p{L}\p{N} _.\-|:/+]/gu, '')
      .trim()
      .slice(0, 80);
    if (clean) out[k] = clean;
  }
  return out;
}

export function resolveAttribution(p: AttributionParams): Attribution {
  const own = p.utm_source === OWN_SITE;
  const ga = /^(\d{1,20}\.\d{1,20})(?:\.(\d{1,20}))?$/.exec(p.gp_ga ?? '');
  const base = {
    ...(own && p.utm_campaign ? { page: p.utm_campaign } : {}),
    ...(own && p.utm_content ? { cta: p.utm_content } : {}),
    ...(ga?.[1] ? { ga: { clientId: ga[1], ...(ga[2] ? { sessionId: ga[2] } : {}) } } : {}),
  };
  const channel = (source: string, medium: string, campaign?: string): Attribution => ({
    source: source.toLowerCase(),
    medium: medium.toLowerCase(),
    ...(campaign ? { campaign } : {}),
    ...base,
  });
  if (p.gp_src) return channel(p.gp_src, p.gp_med ?? 'none', p.gp_cmp);
  if (p.utm_source && !own) return channel(p.utm_source, p.utm_medium ?? 'none', p.utm_campaign);
  if (p.gp_ref) return channel(p.gp_ref.replace(/^www\./i, ''), 'referral');
  if (p.from) return channel(p.from, 'platform');
  return channel(own ? 'gamepro.gg' : 'direct', 'none');
}

/** Campos ocultos que levam a origem até o checkout. */
export function attributionFields(p: AttributionParams): string {
  return PARAMS.filter((k) => p[k])
    .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(p[k] ?? '')}">`)
    .join('');
}

/** `&utm_source=…` para os links internos da página (outra região). */
export function attributionQuery(p: AttributionParams): string {
  return PARAMS.filter((k) => p[k])
    .map((k) => `&${k}=${encodeURIComponent(p[k] ?? '')}`)
    .join('');
}

export function attributionMetadata(at: Attribution): Record<string, string> {
  return {
    gamepro_src: at.source,
    gamepro_med: at.medium,
    ...(at.campaign ? { gamepro_cmp: at.campaign } : {}),
    ...(at.page ? { gamepro_page: at.page } : {}),
    ...(at.cta ? { gamepro_cta: at.cta } : {}),
    ...(at.ga
      ? { gamepro_ga: at.ga.clientId + (at.ga.sessionId ? `.${at.ga.sessionId}` : '') }
      : {}),
  };
}

/** Guarda a origem na primeira vez que a assinatura chega pelo webhook. */
export async function recordAttribution(
  tx: Db,
  subscriptionId: string,
  livemode: boolean,
  metadata: Record<string, string>,
): Promise<void> {
  const { gamepro_src: source, gamepro_med: medium } = metadata;
  if (!source || !medium) return;
  const cut = (v: string | undefined) => v?.slice(0, 80) ?? null;
  const ga = /^(\d{1,20}\.\d{1,20})(?:\.(\d{1,20}))?$/.exec(metadata.gamepro_ga ?? '');
  await tx.query(
    `insert into billing_attributions (stripe_subscription_id, livemode, source, medium, campaign, page, cta,
        ga_client_id, ga_session_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (stripe_subscription_id) do nothing`,
    [
      subscriptionId,
      livemode,
      cut(source),
      cut(medium),
      cut(metadata.gamepro_cmp),
      cut(metadata.gamepro_page),
      cut(metadata.gamepro_cta),
      ga?.[1] ?? null,
      ga?.[2] ?? null,
    ],
  );
}

export interface SalesRow {
  source: string;
  medium: string;
  campaign: string | null;
  checkouts: number;
  trials: number;
  inTrial: number;
  paying: number;
  /** Recebido por moeda, em unidade mínima. */
  revenue: { currency: string; amount: number }[];
}

/** Vendas por canal nos últimos `days` dias: pagamentos abertos, testes, pagantes e valor recebido. */
export async function salesBySource(db: Db, livemode: boolean, days = 90): Promise<SalesRow[]> {
  const opened = await db.query<{
    source: string;
    medium: string;
    campaign: string | null;
    n: number;
  }>(
    `select metadata->>'source' as source, metadata->>'medium' as medium, metadata->>'campaign' as campaign,
            count(distinct metadata->>'session')::int as n
       from audit_logs
      where action = 'billing.checkout.created' and metadata ? 'source'
        and occurred_at > now() - make_interval(days => $1::int)
      group by 1, 2, 3`,
    [days],
  );
  const subs = await db.query<{
    source: string;
    medium: string;
    campaign: string | null;
    trials: number;
    in_trial: number;
    paying: number;
  }>(
    `select t.source, t.medium, t.campaign,
            count(*) filter (where s.trial_end is not null)::int as trials,
            count(*) filter (where s.stripe_status = 'trialing')::int as in_trial,
            count(*) filter (where exists (select 1 from billing_invoices i
              where i.stripe_subscription_id = s.stripe_subscription_id and i.status = 'paid'
                and i.amount_paid > 0))::int as paying
       from billing_attributions t join billing_subscriptions s using (stripe_subscription_id)
      where t.livemode = $1 and t.created_at > now() - make_interval(days => $2::int)
      group by 1, 2, 3`,
    [livemode, days],
  );
  const money = await db.query<{
    source: string;
    medium: string;
    campaign: string | null;
    currency: string;
    amount: string;
  }>(
    `select t.source, t.medium, t.campaign, i.currency, sum(i.amount_paid) as amount
       from billing_attributions t join billing_invoices i using (stripe_subscription_id)
      where t.livemode = $1 and t.created_at > now() - make_interval(days => $2::int)
        and i.status = 'paid' and i.amount_paid > 0
      group by 1, 2, 3, 4 order by 4`,
    [livemode, days],
  );
  const rows = new Map<string, SalesRow>();
  const at = (r: { source: string; medium: string; campaign: string | null }): SalesRow => {
    const key = `${r.source}|${r.medium}|${r.campaign ?? ''}`;
    const row = rows.get(key) ?? {
      source: r.source,
      medium: r.medium,
      campaign: r.campaign,
      checkouts: 0,
      trials: 0,
      inTrial: 0,
      paying: 0,
      revenue: [],
    };
    rows.set(key, row);
    return row;
  };
  for (const r of opened) at(r).checkouts = r.n;
  for (const r of subs)
    Object.assign(at(r), { trials: r.trials, inTrial: r.in_trial, paying: r.paying });
  for (const r of money) at(r).revenue.push({ currency: r.currency, amount: Number(r.amount) });
  return [...rows.values()].sort(
    (x, y) => y.paying - x.paying || y.trials - x.trials || y.checkouts - x.checkouts,
  );
}
