/**
 * Grátis ou pago, por produto (decisão do dono, 25/12/2026).
 *
 * Só conta com o Pagamento Global ligado; desligado, tudo é grátis. Com ele ligado:
 *  - `paid`: a conta nasce no checkout e só o Passe GamePro (ou liberação do admin) entra;
 *  - `free`: quem chega por aquele produto cria a conta na hora e entra sem Passe. Os outros continuam pagos.
 */
import type { Db } from '../db/db.js';
import { getPaymentMode, type PaymentMode } from './payment-mode.js';

export interface ProductPricing {
  pricing: PaymentMode;
  /** O produto recebe qualquer conta nova (ligado, com acesso padrão)? */
  open: boolean;
}

/** Preço gravado do produto. `null`: não é um produto (ex.: o próprio painel do GamePro ID). */
export async function productPricing(db: Db, appKey: string): Promise<ProductPricing | null> {
  const [row] = await db.query<{ pricing: string; open: boolean }>(
    `select pricing, (launch_status = 'enabled' and default_access) as open
       from billing_applications where app_key = $1`,
    [appKey],
  );
  return row ? { pricing: row.pricing === 'free' ? 'free' : 'paid', open: row.open } : null;
}

/** Quem chega por este produto pode criar conta sem pagar? Na dúvida, não. */
export async function freeSignupAllowed(db: Db, appKey: string): Promise<boolean> {
  if ((await getPaymentMode(db)) === 'free') return true;
  const p = await productPricing(db, appKey);
  return p?.pricing === 'free' && p.open;
}
