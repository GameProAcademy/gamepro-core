import type { FastifyRequest } from 'fastify';

/**
 * Defesa contra CSRF além do SameSite=Lax, compatível com `Referrer-Policy: no-referrer`.
 * Com essa política o navegador envia `Origin: null` em todo POST de formulário, inclusive do próprio site
 * (Fetch Standard, "append a request Origin header"). Por isso:
 * - `Origin` igual ao do GamePro ID → aceito;
 * - `Origin` ausente ou `null` → aceito só se `Sec-Fetch-Site` (que não depende da política de referrer)
 *   estiver ausente (cliente não navegador) ou for `same-origin`/`none`;
 * - qualquer outro `Origin` → recusado.
 */
export function sameOriginRequest(req: FastifyRequest, issuerOrigin: string): boolean {
  const origin = req.headers.origin;
  if (origin === issuerOrigin) return true;
  if (origin !== undefined && origin !== 'null') return false;
  const site = req.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}
