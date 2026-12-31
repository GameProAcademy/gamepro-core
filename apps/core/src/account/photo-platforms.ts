import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/db.js';

/**
 * Foto trocada a partir de uma plataforma (ex.: Configurações do Lobby). O navegador fala direto com o GamePro ID, com a
 * sessão que a pessoa já tem aqui; a plataforma não recebe token nem guarda a imagem.
 *
 * Só vale para quem é do mesmo site (`*.gamepro.gg`), porque o cookie de sessão é SameSite=Lax, e só para a origem de um
 * client próprio ativo. As duas rotas da foto são as únicas com CORS e credenciais; nada mais da conta abre.
 */
export async function photoPlatform(req: FastifyRequest, db: Db): Promise<string | null> {
  const origin = req.headers.origin;
  if (!origin || origin === 'null') return null;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-site') return null;
  const rows = await db.query<{ uri: string }>(
    `select unnest(redirect_uris) as uri from oauth_clients
      where status = 'active' and first_party and client_id <> 'gamepro-account'`,
  );
  return rows.some((r) => URL.canParse(r.uri) && new URL(r.uri).origin === origin) ? origin : null;
}

export function allowPhoto(reply: FastifyReply, origin: string): FastifyReply {
  return reply
    .header('access-control-allow-origin', origin)
    .header('access-control-allow-credentials', 'true')
    .header('access-control-allow-methods', 'POST')
    .header('access-control-allow-headers', 'content-type, x-gamepro-id')
    .header('access-control-max-age', '600')
    .header('vary', 'origin')
    .header('cache-control', 'no-store');
}

/** Clients que querem saber na hora, e o caminho em que ouvem, no mesmo endereço do logout global. */
const LISTENERS: Record<string, string> = { 'gamepro-lobby-web': '/auth/profile-changed' };

/**
 * Avisa que a foto mudou. O aviso leva só o GamePro ID, que é público: quem recebe vem buscar a versão atual aqui, então
 * um aviso forjado não muda nada. Falha não atrapalha a troca: a plataforma confere de novo no próximo login.
 */
export async function announcePhoto(db: Db, publicId: string): Promise<void> {
  const rows = await db.query<{ client_id: string; uri: string }>(
    `select client_id, backchannel_logout_uri as uri from oauth_clients
      where status = 'active' and backchannel_logout_uri is not null and client_id = any($1)`,
    [Object.keys(LISTENERS)],
  );
  await Promise.allSettled(
    rows.map((r) =>
      fetch(new URL(LISTENERS[r.client_id] ?? '/', r.uri), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ gamepro_id: publicId }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      }),
    ),
  );
}
