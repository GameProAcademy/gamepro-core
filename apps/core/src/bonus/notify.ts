/**
 * E-mail 1 dia depois que um bônus abre (pedido do dono, 02/01/2027): só para quem tem o anual pago, uma vez por bônus, e
 * um e-mail só para os que abrem juntos. Conta admin e liberação manual não esperam prazo e não recebem.
 */
import { firstName } from '../billing/lobby-mail.js';
import { contactOf, type BillingContext } from '../billing/notify.js';
import type { Db } from '../db/db.js';
import { enqueueEmail } from '../mail/outbox.js';
import { bonusAccess, BONUS_PAID, bonusState } from './access.js';
import { BONUSES, pick } from './content.js';

/** Uma fila por vez, mesmo com duas versões no ar durante um deploy. */
const LOCK = 7_303;
const BATCH = 50;
/** Dias entre a abertura do bônus e o aviso. */
const NOTICE_DAYS = 1;

/** Avisos que faltam e quando cada um vence. Os slugs são constantes do código; o filtro impede qualquer outra coisa. */
export function bonusNoticesDue(): string {
  const list = BONUSES.filter((b) => /^[a-z0-9-]+$/.test(b.slug))
    .map(
      (b) =>
        `('${b.slug}', ${Math.trunc(b.waitDays ?? 0)}, '${new Date(b.since ?? 0).toISOString()}'::timestamptz)`,
    )
    .join(', ');
  if (!list)
    return `select null::uuid as user_id, null::text as slug, null::timestamptz as due where false`;
  return `select p.user_id, b.slug, 
          greatest(p.paid_at + make_interval(days => b.wait), b.since) + make_interval(days => ${NOTICE_DAYS}) as due
     from (${BONUS_PAID}) p
     join users u on u.id = p.user_id and u.status = 'active'
     cross join (values ${list}) as b(slug, wait, since)
    where p.paid_at is not null
      and not exists (select 1 from bonus_notices n where n.user_id = p.user_id and n.bonus_slug = b.slug)
      and not exists (select 1 from admin_role_assignments r where r.user_id = p.user_id and r.revoked_at is null)
      and exists (select 1 from billing_settings where key = 'payment_mode' and value = '"paid"'::jsonb)`;
}

export async function sendBonusNotices(
  db: Db,
  ctx: BillingContext,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock($1::int)', [LOCK]);
    const rows = await tx.query<{ user_id: string; slugs: string[] }>(
      `select user_id, array_agg(slug) as slugs from (${bonusNoticesDue()}) d
        where due <= $1 group by user_id order by min(due) limit ${BATCH}`,
      [now.toISOString()],
    );
    let n = 0;
    for (const r of rows) {
      // Quem decide é a mesma regra da página: se ela não abre o bônus, o aviso não sai.
      const access = await bonusAccess(tx, r.user_id);
      const open = BONUSES.filter(
        (b) => r.slugs.includes(b.slug) && bonusState(b, access, now).state === 'open',
      );
      const c = access.noWait || !open.length ? undefined : await contactOf(tx, r.user_id);
      if (!c) continue;
      await tx.query(
        `insert into bonus_notices (user_id, bonus_slug) select $1, unnest($2::text[])`,
        [r.user_id, open.map((b) => b.slug)],
      );
      await enqueueEmail(tx, ctx.mail, {
        userId: r.user_id,
        to: c.email,
        template: 'bonus_open',
        locale: c.locale,
        vars: {
          name: firstName(c.name),
          url: `${ctx.issuer}/account/bonus?lang=${encodeURIComponent(c.locale)}`,
          items: open.map((b) => ({
            title: pick(b.title, c.locale),
            text: pick(b.short, c.locale),
          })),
        },
      });
      n++;
    }
    return n;
  });
}
