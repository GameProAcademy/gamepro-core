import { resetPaymentModeCache } from '../src/billing/payment-mode.js';
import type { FaceitClient } from '../src/identity/faceit.js';
import { randomBytes, createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { buildApp, type CoreApp } from '../src/app.js';
import type { Db } from '../src/db/db.js';
import type { Env } from '../src/env.js';
import { createClient } from '../src/identity/clients.js';
import { registerUser } from '../src/identity/users.js';
import { SecretBox } from '../src/lib/secret-box.js';
import { generateSigningJwks } from '../src/oidc/keys.js';
import { createTestDb } from './pglite.js';
import type { GaClient } from '../src/billing/ga4.js';
import type { StripeApi } from '../src/billing/stripe-api.js';
import type { LegacyVerifier } from '../src/identity/legacy-auth.js';

export const REDIRECT = 'http://localhost:5173/callback';
export const PASSWORD = 'correct horse battery';
/** Segredo de webhook só de teste (não é de nenhuma conta Stripe). */
export const WEBHOOK_SECRET = 'whsec_testonly0123456789abcdef';

export interface Harness {
  base: string;
  db: Db;
  core: CoreApp;
  env: Env;
  box: SecretBox;
  close(): Promise<void>;
}

let jwksCache: string | undefined;

export async function startHarness(
  opts: {
    loginRateLimit?: number;
    forgotRateLimit?: number;
    linkRateLimit?: number;
    migrationsDir?: string;
    stripe?: StripeApi;
    legacyImport?: boolean;
    legacyHosts?: string;
    legacyVerifier?: LegacyVerifier;
    faceitClient?: FaceitClient;
    ga?: GaClient;
    /** Pagamento Global (0029 começa em 'free'); testes de checkout pedem 'paid'. */
    paymentMode?: 'free' | 'paid';
  } = {},
): Promise<Harness> {
  const db = await createTestDb();
  jwksCache ??= await generateSigningJwks();
  const key = randomBytes(32).toString('base64');
  // O issuer precisa conhecer a porta; reservamos uma porta antes de montar o app.
  const probe = await import('node:net').then(
    (net) =>
      new Promise<number>((resolve) => {
        const s = net.createServer().listen(0, '127.0.0.1', () => {
          const port = (s.address() as AddressInfo).port;
          s.close(() => resolve(port));
        });
      }),
  );
  const base = `http://127.0.0.1:${probe}`;
  const env: Env = {
    NODE_ENV: 'test',
    PORT: probe,
    ISSUER: base,
    DATABASE_URL: 'pglite://memory',
    DATABASE_SSL: 'false',
    DATABASE_SSL_CA: 'system',
    COOKIE_KEYS: 'test-cookie-key-0123456789abcdef0123456789',
    OIDC_JWKS: jwksCache,
    CLIENT_SECRET_ENCRYPTION_KEY: key,
    MAIL_TRANSPORT: 'outbox',
    ALLOW_LOOPBACK_REDIRECTS: 'false',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_MODE: 'test',
    BILLING_GRACE_DAYS: 7,
    BILLING_LEGACY_EMAILS: 'false',
    BILLING_LEGACY_IMPORT: opts.legacyImport ? 'enabled' : 'disabled',
    ...(opts.legacyHosts ? { LEGACY_HOSTS: opts.legacyHosts } : {}),
  };
  const core = await buildApp(env, db, opts);
  if (opts.paymentMode) {
    await db.query(`update billing_settings set value = $1::jsonb where key = 'payment_mode'`, [
      JSON.stringify(opts.paymentMode),
    ]);
  }
  resetPaymentModeCache();
  await core.app.listen({ host: '127.0.0.1', port: probe });
  const box = new SecretBox(key);
  return {
    base,
    db,
    core,
    env,
    box,
    async close() {
      await core.app.close();
      await db.close();
    },
  };
}

export async function seedPublicClient(h: Harness, clientId = 'cs2pro-web') {
  return createClient(
    h.db,
    h.box,
    {
      clientId,
      applicationKey: 'cs2pro',
      name: 'CS2 INSIGHTS',
      type: 'public',
      redirectUris: [REDIRECT],
      postLogoutRedirectUris: ['http://localhost:5173/'],
    },
    { allowLoopback: true },
  );
}

export async function seedUser(h: Harness, email = 'player@example.com') {
  const r = await registerUser(h.db, {
    email,
    password: PASSWORD,
    displayName: 'Player One',
    gameNick: 'PlayerOne',
    locale: 'pt-BR',
  });
  if (!r.ok) throw new Error('seed failed');
  return r.userId;
}

export function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/** Navegador mínimo: segue somente o que pedimos e guarda cookies por nome. */
export class Browser {
  readonly jar = new Map<string, string>();

  constructor(private readonly base: string) {}

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const url = path.startsWith('http') ? path : `${this.base}${path}`;
    const headers = new Headers(init.headers);
    if (this.jar.size) {
      headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    }
    const res = await fetch(url, { ...init, headers, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const idx = pair?.indexOf('=') ?? -1;
      if (!pair || idx < 0) continue;
      const name = pair.slice(0, idx);
      const value = pair.slice(idx + 1);
      if (/expires=Thu, 01 Jan 1970/i.test(c) || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }

  post(path: string, form: Record<string, string>): Promise<Response> {
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
  }
}

export function location(res: Response): string {
  const loc = res.headers.get('location');
  if (!loc) throw new Error(`sem redirect (status ${res.status})`);
  return loc;
}

export function authorizeUrl(params: Record<string, string>): string {
  return `/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    scope: 'openid email profile offline_access',
    redirect_uri: REDIRECT,
    state: randomBytes(8).toString('hex'),
    nonce: randomBytes(8).toString('hex'),
    code_challenge_method: 'S256',
    ...params,
  })}`;
}

/** Executa login completo até receber o authorization code no redirect_uri. */
export async function loginAndGetCode(
  h: Harness,
  browser: Browser,
  opts: { clientId?: string; challenge: string; email?: string; password?: string; state?: string },
): Promise<{ code: string; state: string | null }> {
  const state = opts.state ?? 'st-' + randomBytes(4).toString('hex');
  let res = await browser.request(
    authorizeUrl({
      client_id: opts.clientId ?? 'cs2pro-web',
      code_challenge: opts.challenge,
      state,
    }),
  );
  let loc = location(res);
  if (loc.includes('/interaction/')) {
    const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
    res = await browser.request(loc);
    if (res.status !== 200) throw new Error(`interaction page ${res.status}`);
    res = await browser.post(`/interaction/${uid}/login`, {
      email: opts.email ?? 'player@example.com',
      password: opts.password ?? PASSWORD,
    });
    if (res.status !== 303) throw new Error(`login ${res.status}`);
    loc = location(res);
    // Segue resume → (consent first-party automático) → resume → redirect_uri
    for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++) {
      res = await browser.request(loc);
      loc = location(res);
    }
  }
  const url = new URL(loc);
  const code = url.searchParams.get('code');
  if (!code) throw new Error(`sem code: ${loc}`);
  return { code, state: url.searchParams.get('state') };
}

/**
 * Entra no GamePro ID e para quando a sessão central existe — volte o app com code (Passe vigente) ou pare no
 * portão de acesso pago (200 com o motivo e a ida para /subscribe). Para testes que só precisam da sessão do ID.
 */
export async function loginSession(
  h: Harness,
  browser: Browser,
  opts: { email: string; password?: string; clientId?: string },
): Promise<void> {
  let res = await browser.request(
    authorizeUrl({
      client_id: opts.clientId ?? 'cs2pro-web',
      code_challenge: pkcePair().challenge,
    }),
  );
  let loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  await browser.request(loc);
  res = await browser.post(`/interaction/${uid}/login`, {
    email: opts.email,
    password: opts.password ?? PASSWORD,
  });
  if (res.status !== 303) throw new Error(`login ${res.status}`);
  loc = location(res);
  for (let i = 0; i < 6 && !loc.startsWith(REDIRECT); i++) {
    res = await browser.request(loc);
    if (res.status !== 303) return;
    loc = location(res);
  }
}

export async function tokenRequest(h: Harness, body: Record<string, string>): Promise<Response> {
  return fetch(`${h.base}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
}
