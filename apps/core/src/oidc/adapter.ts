import { createHash } from 'node:crypto';
import type { Adapter, AdapterPayload } from 'oidc-provider';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';
import { redirectUriAllowed } from '../identity/clients.js';
import type { SecretBox } from '../lib/secret-box.js';

interface ClientRow {
  client_id: string;
  application_key: string;
  client_type: 'public' | 'confidential';
  name: string;
  first_party: boolean;
  redirect_uris: string[];
  post_logout_redirect_uris: string[];
  allowed_scopes: string[];
  secret_ciphertext: string | null;
  backchannel_logout_uri: string | null;
}

/** Converte um registro de `oauth_clients` em metadados de cliente OIDC. */
function clientMetadata(
  row: ClientRow,
  box: SecretBox,
  allowLoopback: boolean,
): AdapterPayload | undefined {
  // Defesa em profundidade: mesmo que o banco tenha redirect http (ex.: client de teste), produção sem
  // opt-in nunca o oferece ao provider. Client sem nenhum redirect válido deixa de existir.
  const redirects = row.redirect_uris.filter((u) => redirectUriAllowed(u, allowLoopback));
  if (!redirects.length) return undefined;
  const base: AdapterPayload = {
    client_id: row.client_id,
    client_name: row.name,
    application_type: 'web',
    redirect_uris: redirects,
    post_logout_redirect_uris: row.post_logout_redirect_uris.filter((u) =>
      redirectUriAllowed(u, allowLoopback),
    ),
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: row.allowed_scopes.join(' '),
    gamepro_first_party: row.first_party,
    gamepro_application: row.application_key,
    ...(row.backchannel_logout_uri && redirectUriAllowed(row.backchannel_logout_uri, allowLoopback)
      ? {
          backchannel_logout_uri: row.backchannel_logout_uri,
          backchannel_logout_session_required: true,
        }
      : {}),
  };
  if (row.client_type === 'confidential' && row.secret_ciphertext) {
    return {
      ...base,
      client_secret: box.open(row.secret_ciphertext),
      token_endpoint_auth_method: 'client_secret_basic',
    };
  }
  return { ...base, token_endpoint_auth_method: 'none' };
}

/**
 * Modelos cujo id É a credencial bearer entregue ao cliente. Guardamos só SHA-256(id): quem ler o
 * banco (backup, operador, SQL injection) não obtém tokens utilizáveis. O `jti` é removido do payload
 * gravado e reconstruído na leitura a partir do id apresentado. Ver ADR-0007.
 */
export const BEARER_MODELS = new Set([
  'AccessToken',
  'RefreshToken',
  'AuthorizationCode',
  'ClientCredentials',
  'DeviceCode',
  'BackchannelAuthenticationRequest',
  'PushedAuthorizationRequest',
]);

export function storageId(model: string, id: string): string {
  return BEARER_MODELS.has(model)
    ? `sha256:${createHash('sha256').update(id).digest('base64url')}`
    : id;
}

/** Adapter PostgreSQL para todos os modelos do oidc-provider. */
export function createAdapterClass(db: Db, box: SecretBox, opts: { allowLoopback: boolean }) {
  return class PostgresAdapter implements Adapter {
    readonly #model: string;

    constructor(model: string) {
      this.#model = model;
    }

    async upsert(id: string, payload: AdapterPayload, expiresIn?: number): Promise<void> {
      if (this.#model === 'Client') throw new Error('Clientes são gerenciados pelo Admin do Core');
      const hashed = BEARER_MODELS.has(this.#model);
      const stored: AdapterPayload = hashed ? { ...payload } : payload;
      if (hashed) delete stored.jti;
      await db.query(
        `insert into oidc_payloads (model, id, payload, grant_id, user_code, uid, expires_at)
         values ($1, $2, $3, $4, $5, $6,
                 case when $7::int is null then null else now() + make_interval(secs => $7::int) end)
         on conflict (model, id) do update
           set payload = excluded.payload, grant_id = excluded.grant_id,
               user_code = excluded.user_code, uid = excluded.uid, expires_at = excluded.expires_at`,
        [
          this.#model,
          storageId(this.#model, id),
          stored as Record<string, unknown>,
          payload.grantId ?? null,
          payload.userCode ?? null,
          payload.uid ?? null,
          expiresIn ?? null,
        ],
      );
    }

    async find(id: string): Promise<AdapterPayload | undefined> {
      if (this.#model === 'Client') {
        const row = await one<ClientRow>(
          db,
          `select client_id, application_key, client_type, name, first_party, redirect_uris,
                  post_logout_redirect_uris, allowed_scopes, secret_ciphertext, backchannel_logout_uri
             from oauth_clients where client_id = $1 and status = 'active'`,
          [id],
        );
        return row ? clientMetadata(row, box, opts.allowLoopback) : undefined;
      }
      const found = await this.#findBy('id', storageId(this.#model, id));
      return found && BEARER_MODELS.has(this.#model) ? { ...found, jti: id } : found;
    }

    findByUid(uid: string) {
      return this.#findBy('uid', uid);
    }

    findByUserCode(userCode: string) {
      return this.#findBy('user_code', userCode);
    }

    async #findBy(
      column: 'id' | 'uid' | 'user_code',
      value: string,
    ): Promise<AdapterPayload | undefined> {
      const row = await one<{ payload: AdapterPayload; consumed: number | null }>(
        db,
        `select payload, extract(epoch from consumed_at)::int as consumed
           from oidc_payloads
          where model = $1 and ${column} = $2 and (expires_at is null or expires_at > now())`,
        [this.#model, value],
      );
      if (!row) return undefined;
      return row.consumed ? { ...row.payload, consumed: row.consumed } : row.payload;
    }

    async consume(id: string): Promise<void> {
      await db.query('update oidc_payloads set consumed_at = now() where model = $1 and id = $2', [
        this.#model,
        storageId(this.#model, id),
      ]);
    }

    async destroy(id: string): Promise<void> {
      await db.query('delete from oidc_payloads where model = $1 and id = $2', [
        this.#model,
        storageId(this.#model, id),
      ]);
    }

    async revokeByGrantId(grantId: string): Promise<void> {
      await db.query('delete from oidc_payloads where grant_id = $1', [grantId]);
    }
  };
}
