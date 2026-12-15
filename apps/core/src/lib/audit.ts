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
}
