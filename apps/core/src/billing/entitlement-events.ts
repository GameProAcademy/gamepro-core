/**
 * Aviso `entitlements.update` às plataformas (missão Global Billing & Identity, lacuna G4).
 * Cada aviso leva a foto completa dos direitos vigentes da pessoa naquela plataforma, não a diferença: a
 * plataforma guarda a foto mais nova (pelo `version`) e um aviso repetido ou atrasado não causa dano.
 * Vai pela mesma fila assinada dos avisos de conta (`product_events`), com novas tentativas.
 */
import type { Db } from '../db/db.js';
import { platformTargets } from '../identity/platform-accounts.js';
import { effectiveEntitlements } from './entitlements.js';
import { billingNotice, subscriptionSummary } from './billing-notice.js';

/** Família da trava (o segundo número é a pessoa). Só este arquivo a usa. */
const PHOTO_LOCK = 7_301;

export async function enqueueEntitlementsEvent(
  db: Db,
  userId: string,
  appKeys: string[],
): Promise<number> {
  if (!userId || !appKeys.length) return 0;
  // Dentro de uma transação, `transaction` reaproveita a mesma.
  return db.transaction((tx) => snapshot(tx, userId, appKeys));
}

async function snapshot(db: Db, userId: string, appKeys: string[]): Promise<number> {
  // Uma foto por vez para cada pessoa, até gravar. Sem a trava, uma foto pedida enquanto outra transação ainda
  // não gravou a mudança lia o direito antigo com versão mais nova, e a plataforma ficava com ela.
  await db.query(`select pg_advisory_xact_lock($1::int, hashtext($2))`, [PHOTO_LOCK, userId]);
  const [user] = await db.query<{ public_id: string }>(
    `select public_id from users where id = $1`,
    [userId],
  );
  if (!user) return 0;
  const wanted = new Set(appKeys);
  const targets = (await platformTargets(db)).filter((t) => wanted.has(t.app_key));
  // Versão monotônica do próprio banco: a plataforma descarta fotos mais antigas que a que já tem.
  const [clock] = await db.query<{ v: string }>(
    `select (extract(epoch from clock_timestamp()) * 1000000)::bigint::text as v`,
  );
  // O mesmo aviso de cobrança vale para todas as plataformas (regra única, decidida no Core).
  const billing = targets.length ? await billingNotice(db, userId) : null;
  const subscription = targets.length ? await subscriptionSummary(db, userId) : null;
  for (const t of targets) {
    const entitlements = await effectiveEntitlements(db, userId, t.app_key);
    await db.query(
      `insert into product_events (client_id, app_key, user_id, type, data)
       values ($1, $2, $3, 'entitlements.update', $4)`,
      [
        t.client_id,
        t.app_key,
        userId,
        JSON.stringify({
          gamepro_id: user.public_id,
          version: clock?.v ?? '0',
          entitlements,
          billing,
          subscription,
        }),
      ],
    );
  }
  return targets.length;
}
