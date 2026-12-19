import { z } from 'zod';
import type { Db } from '../db/db.js';
import type { SecretBox } from '../lib/secret-box.js';
import { randomSecret } from '../oidc/keys.js';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/** Redirect aceitável: https sem fragmento; http só em loopback e só quando permitido. */
export function redirectUriAllowed(uri: string, allowLoopback: boolean): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  // Sem curinga nem credenciais embutidas: o redirecionamento é comparado de forma exata.
  if (uri.includes('*') || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return allowLoopback && url.protocol === 'http:' && LOOPBACK.includes(url.hostname);
}

export function newClientSchema(allowLoopback: boolean) {
  const redirect = z
    .url()
    .refine(
      (u) => redirectUriAllowed(u, allowLoopback),
      allowLoopback
        ? 'Redirect URI deve ser https (ou http apenas em localhost) e sem fragmento'
        : 'Redirect URI deve ser https e sem fragmento',
    );
  return z.object({
    clientId: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,63}$/),
    applicationKey: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,63}$/),
    name: z.string().min(1).max(80),
    type: z.enum(['public', 'confidential']),
    redirectUris: z.array(redirect).min(1),
    postLogoutRedirectUris: z.array(redirect).default([]),
    backchannelLogoutUri: redirect.optional(),
    scopes: z
      .array(z.enum(['openid', 'offline_access', 'email', 'profile']))
      .default(['openid', 'offline_access', 'email', 'profile']),
  });
}
export type NewClient = z.input<ReturnType<typeof newClientSchema>>;

/** Cria um OAuth client. Para confidenciais, o segredo só é devolvido nesta chamada. */
export async function createClient(
  db: Db,
  box: SecretBox,
  input: NewClient,
  opts: { allowLoopback: boolean },
): Promise<{ clientId: string; clientSecret?: string }> {
  const c = newClientSchema(opts.allowLoopback).parse(input);
  const secret = c.type === 'confidential' ? randomSecret(32) : undefined;
  await db.query(
    `insert into oauth_clients (client_id, application_key, name, client_type, redirect_uris,
                                post_logout_redirect_uris, allowed_scopes, secret_ciphertext,
                                backchannel_logout_uri)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      c.clientId,
      c.applicationKey,
      c.name,
      c.type,
      c.redirectUris,
      c.postLogoutRedirectUris,
      c.scopes,
      secret ? box.seal(secret) : null,
      c.backchannelLogoutUri ?? null,
    ],
  );
  return secret ? { clientId: c.clientId, clientSecret: secret } : { clientId: c.clientId };
}

/** Gera um segredo novo (o antigo deixa de valer na hora). Devolve null se o client não é confidencial. */
export async function rotateClientSecret(
  db: Db,
  box: SecretBox,
  clientId: string,
): Promise<string | null> {
  const secret = randomSecret(32);
  const rows = await db.query(
    `update oauth_clients set secret_ciphertext = $2, updated_at = now()
      where client_id = $1 and client_type = 'confidential' returning client_id`,
    [clientId, box.seal(secret)],
  );
  return rows.length ? secret : null;
}
