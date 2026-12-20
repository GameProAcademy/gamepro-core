/**
 * Volta para a plataforma de origem. Quando uma plataforma (Academy, CS2 INSIGHTS…) pede login, o
 * GamePro ID guarda qual foi (cookie `gp_return`, só o client_id, 30 min). Se esse login se perde no
 * caminho — senha redefinida, e-mail confirmado, sessão expirada, ou a pessoa entrou direto em
 * id.gamepro.gg — o GamePro ID manda a pessoa de volta para o `initiate_login_uri` da plataforma, que
 * recomeça o login (já entrando sozinho se a sessão do GamePro ID estiver ativa). O cookie sai assim
 * que um login de plataforma termina.
 */
import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/db.js';

export const RETURN_COOKIE = 'gp_return';
const MAX_AGE = 1800;

export function returnCookie(clientId: string, production: boolean): string {
  return [
    `${RETURN_COOKIE}=${encodeURIComponent(clientId)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${MAX_AGE}`,
    ...(production ? ['Secure'] : []),
  ].join('; ');
}

export function clearReturnCookie(production: boolean): string {
  return [
    `${RETURN_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    ...(production ? ['Secure'] : []),
  ].join('; ');
}

export function readReturnCookie(cookieHeader: string | undefined): string | undefined {
  for (const part of (cookieHeader ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === RETURN_COOKIE) {
      const value = decodeURIComponent(v.join('='));
      return /^[a-z0-9][a-z0-9_-]{2,63}$/.test(value) ? value : undefined;
    }
  }
  return undefined;
}

export interface ReturnTarget {
  clientId: string;
  name: string;
  url: string;
}

/** Plataforma para onde voltar (client ativo com `initiate_login_uri`), ou null. */
export async function returnTargetOf(
  db: Db,
  clientId: string | undefined,
): Promise<ReturnTarget | null> {
  if (!clientId) return null;
  const [row] = await db.query<{ name: string; initiate_login_uri: string | null }>(
    `select coalesce(a.name, c.name) as name, c.initiate_login_uri
       from oauth_clients c left join billing_applications a on a.app_key = c.application_key
      where c.client_id = $1 and c.status = 'active'`,
    [clientId],
  );
  return row?.initiate_login_uri ? { clientId, name: row.name, url: row.initiate_login_uri } : null;
}

export function returnTargetFor(db: Db, req: FastifyRequest): Promise<ReturnTarget | null> {
  return returnTargetOf(db, readReturnCookie(req.headers.cookie));
}
