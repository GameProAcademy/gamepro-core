/**
 * SDK oficial do GamePro ID para aplicações do ecossistema (navegador ou servidor).
 * Implementa o lado cliente de OpenID Connect com Authorization Code + PKCE (S256).
 * Nunca contém segredos administrativos; clients confidenciais passam o próprio segredo.
 */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface GameProIdConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  /** Padrão: "openid email profile offline_access". */
  scope?: string;
  /** Só para clients confidenciais executando em servidor. */
  clientSecret?: string;
  fetch?: typeof fetch;
}

export interface LoginRequest {
  url: string;
  /** Guarde estes três valores na sessão do app até o callback. */
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface TokenSet {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

export interface GameProClaims extends JWTPayload {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  locale?: string;
}

export type GameProIdErrorCode =
  | 'state_mismatch'
  | 'authorization_error'
  | 'token_error'
  | 'invalid_id_token'
  | 'discovery_failed'
  | 'userinfo_failed';

export class GameProIdError extends Error {
  constructor(
    readonly code: GameProIdErrorCode,
    message: string,
    readonly oauthError?: string,
  ) {
    super(message);
    this.name = 'GameProIdError';
  }
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  revocation_endpoint: string;
  end_session_endpoint: string;
  jwks_uri: string;
}

function randomString(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return base64url(buf);
}

function base64url(buf: Uint8Array): string {
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function s256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function createGameProId(config: GameProIdConfig) {
  const doFetch = config.fetch ?? fetch;
  const scope = config.scope ?? 'openid email profile offline_access';
  let discovery: Promise<Discovery> | undefined;
  let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

  function discover(): Promise<Discovery> {
    discovery ??= (async () => {
      const res = await doFetch(`${config.issuer}/.well-known/openid-configuration`);
      if (!res.ok) throw new GameProIdError('discovery_failed', `HTTP ${res.status}`);
      const meta = (await res.json()) as Discovery;
      if (meta.issuer !== config.issuer) {
        throw new GameProIdError('discovery_failed', 'issuer divergente');
      }
      return meta;
    })().catch((err: unknown) => {
      discovery = undefined;
      throw err;
    });
    return discovery;
  }

  async function tokenCall(body: Record<string, string>): Promise<TokenSet> {
    const meta = await discover();
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
    };
    const params = new URLSearchParams(body);
    if (config.clientSecret) {
      const creds = `${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`;
      headers.authorization = `Basic ${btoa(creds)}`;
    } else {
      params.set('client_id', config.clientId);
    }
    const res = await doFetch(meta.token_endpoint, { method: 'POST', headers, body: params });
    const json = (await res.json()) as TokenSet & { error?: string; error_description?: string };
    if (!res.ok || json.error) {
      throw new GameProIdError('token_error', json.error_description ?? 'token error', json.error);
    }
    return json;
  }

  async function verifyIdToken(idToken: string, nonce?: string): Promise<GameProClaims> {
    const meta = await discover();
    jwks ??= createRemoteJWKSet(new URL(meta.jwks_uri));
    try {
      const { payload } = await jwtVerify(idToken, jwks, {
        issuer: config.issuer,
        audience: config.clientId,
      });
      if (nonce !== undefined && payload.nonce !== nonce) throw new Error('nonce');
      if (typeof payload.sub !== 'string') throw new Error('sub');
      return payload as GameProClaims;
    } catch (err) {
      throw new GameProIdError('invalid_id_token', (err as Error).message);
    }
  }

  return {
    discover,

    async startLogin(
      opts: { uiLocales?: string; prompt?: 'login' | 'none' } = {},
    ): Promise<LoginRequest> {
      const meta = await discover();
      const state = randomString(16);
      const nonce = randomString(16);
      const codeVerifier = randomString(32);
      const url = new URL(meta.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        scope,
        state,
        nonce,
        code_challenge: await s256(codeVerifier),
        code_challenge_method: 'S256',
        ...(opts.uiLocales ? { ui_locales: opts.uiLocales } : {}),
        ...(opts.prompt ? { prompt: opts.prompt } : {}),
      }).toString();
      return { url: url.toString(), state, nonce, codeVerifier };
    },

    async handleCallback(
      callbackUrl: string,
      expected: { state: string; nonce: string; codeVerifier: string },
    ): Promise<{ tokens: TokenSet; claims: GameProClaims }> {
      const params = new URL(callbackUrl).searchParams;
      if (params.get('state') !== expected.state) {
        throw new GameProIdError('state_mismatch', 'state inválido');
      }
      const error = params.get('error');
      if (error) {
        throw new GameProIdError(
          'authorization_error',
          params.get('error_description') ?? error,
          error,
        );
      }
      const code = params.get('code');
      if (!code) throw new GameProIdError('authorization_error', 'code ausente');
      const tokens = await tokenCall({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.redirectUri,
        code_verifier: expected.codeVerifier,
      });
      if (!tokens.id_token) throw new GameProIdError('invalid_id_token', 'id_token ausente');
      return { tokens, claims: await verifyIdToken(tokens.id_token, expected.nonce) };
    },

    refresh(refreshToken: string): Promise<TokenSet> {
      return tokenCall({ grant_type: 'refresh_token', refresh_token: refreshToken });
    },

    async userinfo(accessToken: string): Promise<GameProClaims> {
      const meta = await discover();
      const res = await doFetch(meta.userinfo_endpoint, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new GameProIdError('userinfo_failed', `HTTP ${res.status}`);
      return (await res.json()) as GameProClaims;
    },

    async revoke(token: string): Promise<void> {
      const meta = await discover();
      const body = new URLSearchParams({ token });
      const headers: Record<string, string> = {
        'content-type': 'application/x-www-form-urlencoded',
      };
      if (config.clientSecret) {
        headers.authorization = `Basic ${btoa(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`)}`;
      } else {
        body.set('client_id', config.clientId);
      }
      await doFetch(meta.revocation_endpoint, { method: 'POST', headers, body });
    },

    async logoutUrl(
      opts: { idTokenHint?: string; postLogoutRedirectUri?: string; state?: string } = {},
    ) {
      const meta = await discover();
      const url = new URL(meta.end_session_endpoint);
      const p = new URLSearchParams({ client_id: config.clientId });
      if (opts.idTokenHint) p.set('id_token_hint', opts.idTokenHint);
      if (opts.postLogoutRedirectUri) p.set('post_logout_redirect_uri', opts.postLogoutRedirectUri);
      if (opts.state) p.set('state', opts.state);
      url.search = p.toString();
      return url.toString();
    },

    verifyIdToken,
  };
}

export type GameProId = ReturnType<typeof createGameProId>;
