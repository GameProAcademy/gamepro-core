import type { Db } from '../db/db.js';

export interface AuditEntry {
  actorUserId?: string | null;
  actorType: 'user' | 'admin' | 'system' | 'client';
  action: string;
  targetType?: string;
  targetId?: string;
  outcome: 'success' | 'failure' | 'denied';
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

/** Eventos que contam como acesso à conta (último IP/login na ficha do membro). */
const ACCESS_ACTIONS = new Set([
  'auth.login',
  'auth.login_link_used',
  'auth.mfa_verify',
  'auth.register',
]);

export async function audit(db: Db, e: AuditEntry): Promise<void> {
  await db.query(
    `insert into audit_logs (actor_user_id, actor_type, action, target_type, target_id, outcome, ip, user_agent, metadata)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      e.actorUserId ?? null,
      e.actorType,
      e.action,
      e.targetType ?? null,
      e.targetId ?? null,
      e.outcome,
      e.ip ?? null,
      e.userAgent?.slice(0, 512) ?? null,
      e.metadata ?? {},
    ],
  );
  if (e.outcome === 'success' && e.actorUserId && e.ip && ACCESS_ACTIONS.has(e.action)) {
    // Login com MFA pendente ainda não é acesso: só conta depois do código (auth.mfa_verify).
    if (e.action === 'auth.login' && e.metadata?.mfa_required === true) return;
    await db.query(
      `update users set last_ip = $2, last_login_at = now(),
          signup_ip = case when $3 then coalesce(signup_ip, $2::inet) else signup_ip end
        where id = $1`,
      [e.actorUserId, e.ip, e.action === 'auth.register'],
    );
  }
}
