import type { Db } from '../db/db.js';
import { can, rolesOf } from '../billing/rbac.js';
import type { UserRecord } from '../identity/users.js';
import { setViewer } from '../lib/request-context.js';
import { ADMIN_NAV } from './nav.js';
import { avatarEtag } from '../identity/avatar.js';

/** Registra o usuário logado na requisição (cartão do jogador + menu da equipe na barra lateral). */
export async function registerViewer(db: Db, user: UserRecord): Promise<void> {
  const roles = await rolesOf(db, user.id);
  const etag = await avatarEtag(db, user.id);
  setViewer({
    photo: etag ? `/avatars/${user.public_id}.webp?v=${etag}` : null,
    displayName: user.display_name,
    publicId: user.public_id,
    country: user.country,
    emailVerified: user.email_verified,
    mfa: user.mfa_email_enabled,
    nav: ADMIN_NAV.flatMap((g) => g.items)
      .filter((i) => can(roles, i.perm))
      .map((i) => i.key),
  });
}
