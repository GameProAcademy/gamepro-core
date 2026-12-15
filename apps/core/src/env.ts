import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Issuer público do GamePro ID, ex.: https://login.gamepro.network */
  ISSUER: z.url(),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: z.enum(['true', 'false']).default('true'),
  /** `supabase`: confia só na CA raiz do Supabase (versionada em certs/); `system`: CAs do sistema. */
  DATABASE_SSL_CA: z.enum(['supabase', 'system']).default('system'),
  /** Chaves de assinatura de cookies, separadas por vírgula (a primeira assina; as demais validam). */
  COOKIE_KEYS: z.string().min(1),
  /** JWKS privado (JSON `{ "keys": [...] }`) usado para assinar ID tokens. */
  OIDC_JWKS: z.string().min(1),
  /** 32 bytes em base64 para cifrar segredos de OAuth clients confidenciais. */
  CLIENT_SECRET_ENCRYPTION_KEY: z.string().min(1),
  /** `outbox` grava e não envia (padrão, seguro para staging); `smtp` envia de verdade. */
  MAIL_TRANSPORT: z.enum(['outbox', 'smtp']).default('outbox'),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  /**
   * Redirect URIs `http://localhost` (loopback) para clients de teste. Fora de produção são sempre aceitas;
   * em produção só com `true` (o staging usa para o client de smoke). O padrão recusa.
   */
  ALLOW_LOOPBACK_REDIRECTS: z.enum(['true', 'false']).default('false'),
  /** Segredos `whsec_…` do endpoint de webhook da Stripe, separados por vírgula. Ausente = webhook desligado. */
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Modo Stripe aceito por este ambiente: `test` (staging) ou `live` (produção). */
  STRIPE_MODE: z.enum(['test', 'live']).default('test'),
  /** Dias de carência em `past_due` (decisão do dono: 7). */
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(7),
});

export function stripeWebhookSecrets(env: Pick<Env, 'STRIPE_WEBHOOK_SECRET'>): string[] {
  return (env.STRIPE_WEBHOOK_SECRET ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^whsec_[A-Za-z0-9]+$/.test(s));
}

export type Env = z.infer<typeof schema>;

/** Loopback http só fora de produção ou com opt-in explícito. */
export function loopbackRedirectsAllowed(env: Pick<Env, 'NODE_ENV' | 'ALLOW_LOOPBACK_REDIRECTS'>) {
  return env.NODE_ENV !== 'production' || env.ALLOW_LOOPBACK_REDIRECTS === 'true';
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const env = schema.parse(source);
  if (env.NODE_ENV === 'production') {
    if (!env.ISSUER.startsWith('https://')) throw new Error('ISSUER deve usar https em produção');
    if (env.COOKIE_KEYS.split(',').some((k) => k.trim().length < 32)) {
      throw new Error('Cada COOKIE_KEYS deve ter ao menos 32 caracteres');
    }
  }
  if (env.STRIPE_WEBHOOK_SECRET && stripeWebhookSecrets(env).length === 0) {
    throw new Error('STRIPE_WEBHOOK_SECRET inválido (esperado whsec_…)');
  }
  if (env.MAIL_TRANSPORT === 'smtp' && (!env.SMTP_URL || !env.MAIL_FROM)) {
    throw new Error('MAIL_TRANSPORT=smtp exige SMTP_URL e MAIL_FROM');
  }
  return env;
}
