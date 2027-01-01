import type { MailConfig } from './mail/outbox.js';
import { z } from 'zod';
import { createGaClient, type GaClient } from './billing/ga4.js';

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
  MAIL_TRANSPORT: z.enum(['outbox', 'smtp', 'hostinger_api']).default('outbox'),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  /** Token da Hostinger Mail API (escopado à caixa remetente). */
  HOSTINGER_MAIL_API_TOKEN: z.string().optional(),
  /** ID do recurso da caixa remetente na Hostinger (ex.: id@gamepro.gg). */
  HOSTINGER_MAILBOX_ID: z
    .string()
    .regex(/^[A-Za-z0-9]+$/)
    .optional(),
  /**
   * Redirect URIs `http://localhost` (loopback) para clients de teste. Fora de produção são sempre aceitas;
   * em produção só com `true` (o staging usa para o client de smoke). O padrão recusa.
   */
  ALLOW_LOOPBACK_REDIRECTS: z.enum(['true', 'false']).default('false'),
  /** Segredos `whsec_…` do endpoint de webhook da Stripe, separados por vírgula. Ausente = webhook desligado. */
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Modo Stripe aceito por este ambiente: `test` (staging) ou `live` (produção). */
  STRIPE_MODE: z.enum(['test', 'live']).default('test'),
  /** Chave secreta (restrita) da Stripe do ambiente: `rk_test_…` no staging, `rk_live_…` em produção. */
  STRIPE_SECRET_KEY: z.string().optional(),
  /** Configuração do Customer Portal (`bpc_…`); ausente = configuração padrão da conta. */
  STRIPE_PORTAL_CONFIGURATION: z
    .string()
    .regex(/^bpc_[A-Za-z0-9]+$/)
    .optional(),
  /** E-mails de cobrança para assinaturas legadas do WordPress (ligar só na virada). */
  BILLING_LEGACY_EMAILS: z.enum(['true', 'false']).default('false'),
  /** Importação dos assinantes legados liberada no Admin. */
  BILLING_LEGACY_IMPORT: z.enum(['enabled', 'disabled']).default('disabled'),
  /** Dias de carência em `past_due` (decisão do dono: 7). */
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(7),
  /**
   * Hosts antigos do GamePro ID (ex.: hub.gamepro.gg), separados por vírgula: redirecionam (308) para o
   * ISSUER. O webhook da Stripe e as imagens dos e-mails continuam respondendo neles (a Stripe não segue
   * redirects e e-mails antigos apontam para lá).
   */
  LEGACY_HOSTS: z
    .string()
    .regex(/^[a-z0-9.-]+(,[a-z0-9.-]+)*$/)
    .optional(),
  /**
   * Migração de senha por prova de posse (ADR-0012): URL do Supabase da Academy e a chave publicável dele
   * (não é segredo). Sem as duas, contas importadas só entram depois de redefinir a senha.
   */
  LEGACY_ACADEMY_AUTH_URL: z.url().startsWith('https://').optional(),
  LEGACY_ACADEMY_ANON_KEY: z.string().min(20).optional(),
  /** Entrar com FACEIT no GamePro ID: client "GamePro ID" da FACEIT (redirect = ISSUER/auth/faceit/callback). */
  FACEIT_CLIENT_ID: z.string().min(8).optional(),
  FACEIT_CLIENT_SECRET: z.string().min(16).optional(),
  /** Google Analytics do gamepro.gg (venda por canal, billing/ga4.ts). Sem os dois, nada é enviado ao Google. */
  GA4_MEASUREMENT_ID: z
    .string()
    .regex(/^G-[A-Z0-9]+$/)
    .optional(),
  GA4_API_SECRET: z.string().min(10).optional(),
});

export function legacyHosts(env: Pick<Env, 'LEGACY_HOSTS'>): string[] {
  return (env.LEGACY_HOSTS ?? '').split(',').filter(Boolean);
}

export function stripeWebhookSecrets(env: Pick<Env, 'STRIPE_WEBHOOK_SECRET'>): string[] {
  return (env.STRIPE_WEBHOOK_SECRET ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^whsec_[A-Za-z0-9]+$/.test(s));
}

export type Env = z.infer<typeof schema>;

/** Google Analytics pelo servidor, quando o ambiente tem as duas variáveis. */
export function gaFromEnv(
  env: Pick<Env, 'GA4_MEASUREMENT_ID' | 'GA4_API_SECRET'>,
): GaClient | undefined {
  return env.GA4_MEASUREMENT_ID && env.GA4_API_SECRET
    ? createGaClient(env.GA4_MEASUREMENT_ID, env.GA4_API_SECRET)
    : undefined;
}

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
  if (env.STRIPE_SECRET_KEY) {
    const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.exec(env.STRIPE_SECRET_KEY);
    if (!m) throw new Error('STRIPE_SECRET_KEY inválida');
    // A chave tem de ser do mesmo modo do ambiente: chave Live no staging (ou de teste em produção) é recusada.
    if (m[2] !== env.STRIPE_MODE)
      throw new Error('STRIPE_SECRET_KEY não corresponde a STRIPE_MODE');
  }
  if (env.STRIPE_WEBHOOK_SECRET && stripeWebhookSecrets(env).length === 0) {
    throw new Error('STRIPE_WEBHOOK_SECRET inválido (esperado whsec_…)');
  }
  if (
    env.MAIL_TRANSPORT === 'hostinger_api' &&
    (!env.HOSTINGER_MAIL_API_TOKEN || !env.HOSTINGER_MAILBOX_ID)
  ) {
    throw new Error(
      'MAIL_TRANSPORT=hostinger_api exige HOSTINGER_MAIL_API_TOKEN e HOSTINGER_MAILBOX_ID',
    );
  }
  if (env.MAIL_TRANSPORT === 'smtp' && (!env.SMTP_URL || !env.MAIL_FROM)) {
    throw new Error('MAIL_TRANSPORT=smtp exige SMTP_URL e MAIL_FROM');
  }
  return env;
}

/** Configuração de e-mail a partir do ambiente (um só lugar para app e worker). */
export function mailConfigFromEnv(env: Env): MailConfig {
  const name = /^\s*"?([^"<]+?)"?\s*</.exec(env.MAIL_FROM ?? '')?.[1]?.trim();
  return {
    transport: env.MAIL_TRANSPORT,
    smtpUrl: env.SMTP_URL,
    from: env.MAIL_FROM,
    hostingerApiToken: env.HOSTINGER_MAIL_API_TOKEN,
    hostingerMailboxId: env.HOSTINGER_MAILBOX_ID,
    fromName: name,
  };
}
