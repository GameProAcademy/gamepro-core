import type { Db } from '../db/db.js';
import type { Locale } from '../identity/users.js';
import type { BillingTemplate } from '../mail/billing-templates.js';
import type { MailConfig } from '../mail/outbox.js';
import { enqueueEmail } from '../mail/outbox.js';
import type { EmailVars } from '../mail/templates.js';

/** Contexto para e-mails de cobrança. Sem ele (testes de unidade, CLI), nada é enfileirado. */
export interface BillingContext {
  issuer: string;
  mail: MailConfig;
  /**
   * E-mails ao cliente de assinaturas legadas (WordPress). Desligado enquanto o WordPress/UAP ainda envia os
   * dele (evita e-mail em dobro); ligar só na virada aprovada.
   */
  legacyCustomerEmails: boolean;
  /** Chaves do link de descadastro (as dos cookies: a primeira assina, as outras ainda valem). Sem elas, nenhum convite sai. */
  linkKeys?: string[];
}

export interface Contact {
  userId: string;
  email: string;
  locale: Locale;
  name: string;
}

export async function contactOf(db: Db, userId: string): Promise<Contact | undefined> {
  const [row] = await db.query<{ email: string; preferred_locale: Locale; display_name: string }>(
    `select e.email, p.preferred_locale, p.display_name
       from user_emails e join user_profiles p using (user_id)
       join users u on u.id = e.user_id and u.status = 'active'
      where e.user_id = $1 and e.is_primary`,
    [userId],
  );
  return row
    ? { userId, email: row.email, locale: row.preferred_locale, name: row.display_name }
    : undefined;
}

export async function notifyUser(
  db: Db,
  ctx: BillingContext | undefined,
  userId: string,
  template: BillingTemplate,
  vars: (c: Contact) => EmailVars,
): Promise<boolean> {
  if (!ctx) return false;
  const c = await contactOf(db, userId);
  if (!c) return false;
  await enqueueEmail(db, ctx.mail, {
    userId,
    to: c.email,
    template,
    locale: c.locale,
    vars: { name: c.name, ...vars(c) },
  });
  return true;
}

/** Alerta a super_admin e billing_admin ativos. */
export async function notifyAdmins(
  db: Db,
  ctx: BillingContext | undefined,
  template: BillingTemplate,
  vars: EmailVars,
): Promise<number> {
  if (!ctx) return 0;
  const admins = await db.query<{ user_id: string }>(
    `select distinct user_id from admin_role_assignments
      where revoked_at is null and role in ('super_admin', 'billing_admin')`,
  );
  let n = 0;
  for (const a of admins) {
    if (
      await notifyUser(db, ctx, a.user_id, template, () => ({
        ...vars,
        url: `${ctx.issuer}/admin/subscriptions`,
      }))
    )
      n++;
  }
  return n;
}
