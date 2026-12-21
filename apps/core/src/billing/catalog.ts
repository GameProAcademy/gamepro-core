import { z } from 'zod';
import type { Db } from '../db/db.js';
import { listAll, type StripeApi } from './stripe-api.js';
import { marketFromNickname, type Market } from './region.js';

/**
 * Espelho de teste do Passe CS2 PRO (Stripe Test Mode, criado em 15/12/2026 com os mesmos 7 grupos de
 * moeda e os mesmos valores do Live). Decisão do dono: produtos de teste liberam os mesmos apps, mas
 * **só** em ambiente de teste.
 */
export const TEST_MODE_PASS_PRODUCT = 'prod_VodPVzv2LLu9ze';
export const LIVE_PASS_PRODUCT = 'prod_MtQPESsspzMqbw';
const ALL_APPS = ['cs2pro', 'academy', 'community'] as const;
/**
 * Conteúdo bônus da Academy (cursos "Bonus Content" EN/ES/FR/BR/PT no WordPress: 19276, 19280, 19279, 19282,
 * 19281). Na receita "Assinatura Aprovada" do Automator, quem paga mensal é desmatriculado deles: só o anual
 * recebe. No Core vira um direito próprio, concedido apenas por item com ciclo anual.
 */
export const BONUS_ENTITLEMENT = 'bonus_content';

/**
 * Cria as políticas de acesso do produto de teste (livemode=false). Recusa em ambiente Live: entitlements
 * de teste nunca existem em produção. Além disso, a política só vale para assinaturas do mesmo modo.
 */
export async function seedTestModePolicies(db: Db, stripeMode: 'test' | 'live'): Promise<number> {
  if (stripeMode !== 'test') throw new Error('políticas de teste são proibidas em ambiente Live');
  let n = 0;
  const policies: [string, string, string | null][] = [
    ...ALL_APPS.map((app): [string, string, string | null] => [app, 'all_access', null]),
    // Igual ao Live: conteúdo bônus da Academy só para o plano anual.
    ['academy', BONUS_ENTITLEMENT, 'year'],
  ];
  for (const [app, entitlement, interval] of policies) {
    const rows = await db.query(
      `insert into billing_access_policies (stripe_product_id, app_key, entitlement_key, livemode, recurring_interval)
       values ($1, $2, $3, false, $4)
       on conflict do nothing returning id`,
      [TEST_MODE_PASS_PRODUCT, app, entitlement, interval],
    );
    n += rows.length;
  }
  return n;
}

const productSchema = z.object({
  id: z.string().regex(/^prod_[A-Za-z0-9]+$/),
  name: z.string(),
  active: z.boolean(),
  livemode: z.boolean(),
});

const priceSchema = z.object({
  id: z.string().regex(/^price_[A-Za-z0-9]+$/),
  product: z.union([z.string(), z.object({ id: z.string() }).transform((p) => p.id)]),
  currency: z.string().regex(/^[a-z]{3}$/),
  unit_amount: z.number().int().nullable(),
  active: z.boolean(),
  livemode: z.boolean(),
  nickname: z.string().nullable().optional(),
  recurring: z
    .object({ interval: z.enum(['day', 'week', 'month', 'year']), interval_count: z.number() })
    .nullable(),
});

/**
 * Copia produtos e preços da Stripe (fonte da verdade) para o espelho local. Nunca cria nem altera nada na
 * Stripe. `checkout_enabled` não é tocado: liberar um preço para venda é decisão do Admin.
 */
export async function syncCatalog(
  db: Db,
  api: StripeApi,
): Promise<{ products: number; prices: number }> {
  const products = (await listAll(api, '/v1/products')).map((p) => productSchema.parse(p));
  const prices = (await listAll(api, '/v1/prices')).map((p) => priceSchema.parse(p));
  await db.transaction(async (tx) => {
    for (const p of products) {
      await tx.query(
        `insert into billing_products (stripe_product_id, livemode, name, active) values ($1, $2, $3, $4)
         on conflict (stripe_product_id) do update set name = excluded.name, active = excluded.active, synced_at = now()`,
        [p.id, p.livemode, p.name.slice(0, 200), p.active],
      );
    }
    for (const p of prices) {
      if (!products.some((prod) => prod.id === p.product)) continue;
      await tx.query(
        `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
            recurring_interval, recurring_interval_count, active, nickname)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (stripe_price_id) do update set active = excluded.active, unit_amount = excluded.unit_amount,
            nickname = excluded.nickname, synced_at = now()`,
        [
          p.id,
          p.product,
          p.livemode,
          p.currency,
          p.unit_amount,
          p.recurring?.interval ?? null,
          p.recurring?.interval_count ?? null,
          p.active,
          p.nickname ? p.nickname.slice(0, 120) : null,
        ],
      );
      // Preço desativado na Stripe nunca fica vendável aqui.
      if (!p.active) {
        await tx.query(
          'update billing_prices set checkout_enabled = false where stripe_price_id = $1',
          [p.id],
        );
      }
    }
    // Preço recorrente novo do produto de um plano entra no plano (não fica vendável sozinho).
    await tx.query(
      `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id)
       select pr.stripe_price_id, pr.livemode, pl.id
         from billing_prices pr
         join gamepro_plans pl on (pr.livemode and pr.stripe_product_id = pl.stripe_product_id)
                               or (not pr.livemode and pr.stripe_product_id = pl.stripe_test_product_id)
        where pr.recurring_interval is not null
       on conflict do nothing`,
    );
    // Mercado regional pelo rótulo do preço na Stripe (preço sem rótulo conhecido fica sem mercado).
    const unmarked = await tx.query<{ stripe_price_id: string; nickname: string | null }>(
      `select pp.stripe_price_id, pr.nickname from gamepro_plan_prices pp
         join billing_prices pr on pr.stripe_price_id = pp.stripe_price_id
        where pp.market is null`,
    );
    for (const u of unmarked) {
      const market = marketFromNickname(u.nickname);
      if (market)
        await tx.query(`update gamepro_plan_prices set market = $2 where stripe_price_id = $1`, [
          u.stripe_price_id,
          market,
        ]);
    }
  });
  return { products: products.length, prices: prices.length };
}

export interface SellablePrice {
  stripe_price_id: string;
  stripe_product_id: string;
  product_name: string;
  currency: string;
  unit_amount: number;
  recurring_interval: string;
  /** Rótulo do mercado na Stripe (ex.: "Dólar / LATAM"); diferencia preços da mesma moeda. */
  nickname: string | null;
  /** Plano GamePro a que o preço pertence. */
  plan_slug: string;
  plan_name: string;
  /** Mercado regional explícito do preço; null = sem mercado (só aparece em "outros mercados"). */
  market: Market | null;
}

/**
 * Preços à venda no modo deste ambiente (lista fechada: o frontend nunca define preço). Só vende preço ativo,
 * liberado pelo Admin e vinculado a um plano GamePro ativo.
 */
export async function sellablePrices(db: Db, livemode: boolean): Promise<SellablePrice[]> {
  const rows = await db.query<SellablePrice & { unit_amount: string }>(
    `select pr.stripe_price_id, pr.stripe_product_id, p.name as product_name, pr.currency,
            pr.unit_amount, pr.recurring_interval, pr.nickname, pl.slug as plan_slug, pl.name as plan_name, pp.market
       from billing_prices pr join billing_products p using (stripe_product_id)
       join gamepro_plan_prices pp on pp.stripe_price_id = pr.stripe_price_id and pp.livemode = pr.livemode
       join gamepro_plans pl on pl.id = pp.plan_id and pl.status = 'active'
      where pr.checkout_enabled and pr.active and p.active and pr.livemode = $1
        and pr.unit_amount is not null and pr.recurring_interval is not null
      order by p.name, pr.currency, pr.recurring_interval, pr.unit_amount`,
    [livemode],
  );
  return rows.map((r) => ({ ...r, unit_amount: Number(r.unit_amount) }));
}
