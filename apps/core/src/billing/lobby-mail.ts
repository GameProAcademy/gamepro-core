/**
 * E-mails do Lobby e convites do Passe (pedido do dono, 31/12/2026).
 *  - Boas-vindas: uma vez, a quem tem conta no Lobby, com link que entra direto nele.
 *  - Convite: a cada 4 dias, uma mensagem diferente, só a quem usa o ecossistema de graça e aceitou novidades por
 *    e-mail. Assinou, recebeu liberação do admin ou se descadastrou: para.
 * O andamento é a própria fila de e-mails (`email_outbox`): não há outro estado para ficar fora de sincronia.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from '../db/db.js';
import { issueToken } from '../identity/tokens.js';
import { MARKETING_CONSENT_VERSION } from '../identity/users.js';
import { inviteTemplate, PASS_INVITES } from '../mail/lobby-templates.js';
import { enqueueEmail } from '../mail/outbox.js';
import { contactOf, type BillingContext } from './notify.js';
import { getPaymentMode } from './payment-mode.js';

export const INVITE_EVERY_DAYS = 4;
const DAY_MS = 86_400_000;
/** Quem acabou de criar a conta já recebeu outro e-mail nosso: as boas-vindas do Lobby esperam um dia. */
const WELCOME_WAIT_DAYS = 1;
const WELCOME_LINK_DAYS = 3;
/** Uma fila por vez, mesmo com duas versões no ar durante um deploy. */
const LOCK = 7_302;

const NOT_ADMIN = `not exists (select 1 from admin_role_assignments r where r.user_id = u.id and r.revoked_at is null)`;

/** Próximo convite de cada pessoa elegível: qual é e quando vence. */
export const INVITES_DUE = `
  select s.user_id, s.sent + 1 as step, coalesce(s.last, s.created_at) + interval '${INVITE_EVERY_DAYS} days' as due from (
    select u.id as user_id, u.created_at, count(o.id)::int as sent, max(o.created_at) as last
      from users u left join email_outbox o on o.user_id = u.id and o.template like 'pass\\_invite\\_%'
     where u.status = 'active' and ${NOT_ADMIN}
       and coalesce((select c.granted from user_consents c where c.user_id = u.id and c.kind = 'marketing'
                      order by c.recorded_at desc, c.id desc limit 1), false)
       and not exists (select 1 from entitlement_grants g where g.user_id = u.id and g.status in ('active', 'grace'))
     group by u.id) s
   where s.sent < ${PASS_INVITES}
     and exists (select 1 from billing_settings where key = 'payment_mode' and value = '"paid"'::jsonb)`;

/** "CARLOS ROBERTO DE FREITAS" → "Carlos". */
export const firstName = (name: string) => {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first === first.toUpperCase() || first === first.toLowerCase()
    ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase()
    : first;
};

const mac = (key: string, userId: string) =>
  createHmac('sha256', key).update(`unsubscribe:${userId}`).digest('base64url');
export const unsubscribeToken = (key: string, userId: string) => `${userId}.${mac(key, userId)}`;
/** Devolve a pessoa do link, ou null se ele não foi feito por nós. */
export function readUnsubscribe(keys: string[], raw: unknown): string | null {
  const m = typeof raw === 'string' ? /^([0-9a-f-]{36})\.([\w-]{43})$/.exec(raw) : null;
  const [, userId = '', sig = ''] = m ?? [];
  return m && keys.some((k) => timingSafeEqual(Buffer.from(mac(k, userId)), Buffer.from(sig)))
    ? userId
    : null;
}
export async function unsubscribe(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into user_consents (user_id, kind, version, granted, source)
       select id, 'marketing', $2, false, 'account' from users where id = $1`,
      [userId, MARKETING_CONSENT_VERSION],
    );
    // Convite já na fila também não sai.
    await tx.query(
      `update email_outbox set status = 'held', html = null, text_body = null
        where user_id = $1 and status = 'pending' and template like 'pass\\_invite\\_%'`,
      [userId],
    );
  });
}

export async function sendLobbyWelcomes(
  db: Db,
  ctx: BillingContext,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock($1::int)', [LOCK]);
    const rows = await tx.query<{ id: string; created_at: string | Date }>(
      `select u.id, u.created_at from users u
         join user_product_accounts a on a.user_id = u.id and a.app_key = 'lobby' and a.status = 'active'
        where u.status = 'active' and ${NOT_ADMIN}
          and not exists (select 1 from email_outbox o where o.user_id = u.id and o.template = 'lobby_welcome')
        order by u.created_at limit 50`,
    );
    let n = 0;
    for (const u of rows) {
      const c = await contactOf(tx, u.id);
      if (!c) continue;
      const at = new Date(
        Math.max(now.getTime(), new Date(u.created_at).getTime() + WELCOME_WAIT_DAYS * DAY_MS),
      );
      const ttl = (at.getTime() - now.getTime() + WELCOME_LINK_DAYS * DAY_MS) / 1000;
      const token = await issueToken(
        tx,
        u.id,
        'welcome_login',
        null,
        undefined,
        Math.round(ttl),
        true,
      );
      if (!token) continue;
      await enqueueEmail(tx, ctx.mail, {
        userId: u.id,
        to: c.email,
        template: 'lobby_welcome',
        locale: c.locale,
        vars: {
          name: firstName(c.name),
          url: `${ctx.issuer}/welcome?token=${token}&app=lobby&lang=${encodeURIComponent(c.locale)}`,
        },
        sendAt: at,
      });
      n++;
    }
    return n;
  });
}

export async function sendPassInvites(
  db: Db,
  ctx: BillingContext,
  now = new Date(),
): Promise<number> {
  const key = ctx.linkKeys?.[0];
  if (!key || (await getPaymentMode(db)) !== 'paid') return 0;
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock($1::int)', [LOCK]);
    const rows = await tx.query<{ user_id: string; step: number }>(
      `select user_id, step from (${INVITES_DUE}) d where due <= $1 order by due limit 50`,
      [now.toISOString()],
    );
    let n = 0;
    for (const r of rows) {
      const c = await contactOf(tx, r.user_id);
      if (!c) continue;
      const lang = encodeURIComponent(c.locale);
      await enqueueEmail(tx, ctx.mail, {
        userId: r.user_id,
        to: c.email,
        template: inviteTemplate(r.step),
        locale: c.locale,
        vars: {
          name: firstName(c.name),
          url: `${ctx.issuer}/subscribe?lang=${lang}&utm_source=email&utm_medium=convite&utm_campaign=passe_${r.step}`,
          unsubscribeUrl: `${ctx.issuer}/unsubscribe?u=${unsubscribeToken(key, r.user_id)}&lang=${lang}`,
        },
      });
      n++;
    }
    return n;
  });
}
