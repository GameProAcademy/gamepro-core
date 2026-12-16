import type { Db } from '../db/db.js';
import { can, rolesOf } from '../billing/rbac.js';
import type { UserRecord } from '../identity/users.js';
import { setViewer } from '../lib/request-context.js';

/** Registra o usuário logado na requisição (cartão do jogador + atalhos de admin na barra lateral). */
export async function registerViewer(db: Db, user: UserRecord): Promise<void> {
  const roles = await rolesOf(db, user.id);
  setViewer({
    displayName: user.display_name,
    publicId: user.public_id,
    country: user.country,
    emailVerified: user.email_verified,
    mfa: user.mfa_email_enabled,
    admin: { members: can(roles, 'users_view'), billing: can(roles, 'view') },
  });
}
