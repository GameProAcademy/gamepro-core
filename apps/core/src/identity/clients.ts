import { z } from 'zod';
import type { Db } from '../db/db.js';
import type { SecretBox } from '../lib/secret-box.js';
import { randomSecret } from '../oidc/keys.js';

const httpsOrLocal = z.url().refine((u) => {
  const url = new URL(u);
  if (url.hash) return false;
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  );
}, 'Redirect URI deve ser https (ou http apenas em localhost) e sem fragmento');

export const newClientSchema = z.object({
  clientId: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,63}$/),
  applicationKey: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,63}$/),
  name: z.string().min(1).max(80),
  type: z.enum(['public', 'confidential']),
  redirectUris: z.array(httpsOrLocal).min(1),
  postLogoutRedirectUris: z.array(httpsOrLocal).default([]),
  scopes: z
    .array(z.enum(['openid', 'offline_access', 'email', 'profile']))
    .default(['openid', 'offline_access', 'email', 'profile']),
});
export type NewClient = z.input<typeof newClientSchema>;

/** Cria um OAuth client. Para confidenciais, o segredo só é devolvido nesta chamada. */
export async function createClient(
  db: Db,
  box: SecretBox,
  input: NewClient,
): Promise<{ clientId: string; clientSecret?: string }> {
  const c = newClientSchema.parse(input);
  const secret = c.type === 'confidential' ? randomSecret(32) : undefined;
  await db.query(
    `insert into oauth_clients (client_id, application_key, name, client_type, redirect_uris,
                                post_logout_redirect_uris, allowed_scopes, secret_ciphertext)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      c.clientId,
      c.applicationKey,
      c.name,
      c.type,
      c.redirectUris,
      c.postLogoutRedirectUris,
      c.scopes,
      secret ? box.seal(secret) : null,
    ],
  );
  return secret ? { clientId: c.clientId, clientSecret: secret } : { clientId: c.clientId };
}
