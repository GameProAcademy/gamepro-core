import { randomBytes, randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair } from 'jose';

/** Gera o JWKS privado de assinatura (RS256) usado em OIDC_JWKS. */
export async function generateSigningJwks(): Promise<string> {
  const { privateKey } = await generateKeyPair('RS256', { extractable: true, modulusLength: 3072 });
  const jwk = await exportJWK(privateKey);
  return JSON.stringify({ keys: [{ ...jwk, kid: randomUUID(), alg: 'RS256', use: 'sig' }] });
}

export function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
