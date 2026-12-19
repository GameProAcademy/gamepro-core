import type Provider from 'oidc-provider';
import type { Db } from '../db/db.js';
import { audit } from '../lib/audit.js';

/**
 * Logout global (ADR-0012). Apaga sessão, grants e tokens da conta no GamePro ID e avisa cada produto que
 * tinha sessão aberta por OpenID Connect Back-Channel Logout 1.0: o produto recebe um `logout_token` assinado
 * e derruba a sessão local (ex.: sessões do Supabase). Sem isso, a sessão local sobreviveria até expirar.
 *
 * `onlyApp`: avisa só os clients de um produto (ex.: o Admin tirou o acesso a ele).
 */

const SESSION_MODELS = ['Session', 'Grant', 'AccessToken', 'RefreshToken', 'AuthorizationCode'];

interface SessionRow {
  payload: { authorizations?: Record<string, { sid?: string }> };
}

/** O tipo publicado do client não declara o método de back-channel do oidc-provider 9. */
interface BackchannelClient {
  backchannelLogoutUri?: string;
  metadata(): Record<string, unknown>;
  backchannelLogout(sub: string, sid: string): Promise<void>;
}

export interface GlobalLogoutResult {
  revoked: number;
  notified: number;
  failed: number;
}

/** Envia o logout token a cada client com `backchannel_logout_uri`. Falha de um produto não para os outros. */
async function notifyClients(
  provider: Provider,
  db: Db,
  userId: string,
  sessions: SessionRow[],
  onlyApp?: string,
): Promise<{ notified: number; failed: number }> {
  const targets = new Map<string, Set<string>>();
  for (const s of sessions) {
    for (const [clientId, auth] of Object.entries(s.payload.authorizations ?? {})) {
      const sids = targets.get(clientId) ?? new Set<string>();
      if (auth.sid) sids.add(auth.sid);
      targets.set(clientId, sids);
    }
  }
  let notified = 0;
  let failed = 0;
  for (const [clientId, sids] of targets) {
    const client = (await provider.Client.find(clientId)) as BackchannelClient | undefined;
    if (!client?.backchannelLogoutUri) continue;
    if (onlyApp && client.metadata().gamepro_application !== onlyApp) continue;
    for (const sid of sids.size ? sids : new Set([''])) {
      try {
        await client.backchannelLogout(userId, sid);
        notified++;
      } catch {
        failed++;
      }
    }
  }
  if (notified || failed) {
    await audit(db, {
      actorUserId: null,
      actorType: 'system',
      action: 'auth.backchannel_logout',
      targetType: 'user',
      targetId: userId,
      outcome: failed ? 'failure' : 'success',
      metadata: { notified, failed, app: onlyApp ?? null },
    });
  }
  return { notified, failed };
}

/** Encerra tudo da conta (sessão central, grants e tokens) e avisa os produtos. */
export async function globalLogout(
  provider: Provider,
  db: Db,
  userId: string,
): Promise<GlobalLogoutResult> {
  const sessions = await db.query<SessionRow>(
    `select payload from oidc_payloads where model = 'Session' and payload->>'accountId' = $1`,
    [userId],
  );
  const rows = await db.query(
    `delete from oidc_payloads where model = any($1::text[]) and payload->>'accountId' = $2 returning id`,
    [SESSION_MODELS, userId],
  );
  const n = await notifyClients(provider, db, userId, sessions, undefined);
  return { revoked: rows.length, ...n };
}

/**
 * Acesso a um produto retirado: os tokens daquele produto já param de renovar (findAccount); aqui o produto é
 * avisado para derrubar a sessão local na hora. A sessão central e os outros produtos continuam.
 */
export async function productLogout(
  provider: Provider,
  db: Db,
  userId: string,
  appKey: string,
): Promise<{ notified: number; failed: number }> {
  const sessions = await db.query<SessionRow>(
    `select payload from oidc_payloads where model = 'Session' and payload->>'accountId' = $1`,
    [userId],
  );
  return notifyClients(provider, db, userId, sessions, appKey);
}
