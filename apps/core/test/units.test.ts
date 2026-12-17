import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveLocale, t } from '../src/i18n/messages.js';
import { MESSAGES } from '../src/i18n/messages.js';
import { SecretBox } from '../src/lib/secret-box.js';
import { isOidcPath } from '../src/oidc/provider.js';
import { loadEnv } from '../src/env.js';
import { createClient } from '../src/identity/clients.js';
import { createTestDb } from './pglite.js';

describe('SecretBox', () => {
  const box = new SecretBox(randomBytes(32).toString('base64'));
  it('cifra e decifra', () => {
    const sealed = box.seal('s3cr3t');
    expect(sealed).not.toContain('s3cr3t');
    expect(box.open(sealed)).toBe('s3cr3t');
  });
  it('detecta adulteração', () => {
    const parts = box.seal('s3cr3t').split('.');
    parts[2] = Buffer.from('tampered').toString('base64url');
    expect(() => box.open(parts.join('.'))).toThrow();
  });
  it('recusa chave de tamanho errado', () => {
    expect(() => new SecretBox(randomBytes(16).toString('base64'))).toThrow();
  });
});

describe('i18n', () => {
  it('todos os idiomas têm todas as chaves', () => {
    const keys = Object.keys(MESSAGES['pt-BR']).sort();
    for (const m of Object.values(MESSAGES)) expect(Object.keys(m).sort()).toEqual(keys);
  });
  it('resolve idiomas', () => {
    expect(resolveLocale('fr-CA')).toBe('fr');
    expect(resolveLocale('pt-PT')).toBe('pt-PT');
    expect(resolveLocale('pt')).toBe('pt-BR');
    expect(resolveLocale(undefined, 'de-DE,en;q=0.8')).toBe('en');
    // Sem idioma que atendemos: inglês (decisão do dono).
    expect(resolveLocale('xx')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(t('en', 'signInLead', { app: 'Academy' })).toContain('Academy');
  });
});

describe('idioma pela geolocalização', () => {
  it('país → idioma; países com mais de um idioma nosso ficam para o navegador', async () => {
    const { localeForCountry } = await import('../src/i18n/geo-locale.js');
    expect(localeForCountry('BR')).toBe('pt-BR');
    expect(localeForCountry('pt')).toBe('pt-PT');
    expect(localeForCountry('AO')).toBe('pt-PT');
    expect(localeForCountry('MX')).toBe('es');
    expect(localeForCountry('AR')).toBe('es');
    expect(localeForCountry('SN')).toBe('fr');
    expect(localeForCountry('US')).toBe('en');
    for (const c of ['DE', 'BE', 'CH', 'CA', 'LU', undefined])
      expect(localeForCountry(c)).toBeUndefined();
  });
});

describe('roteamento e configuração', () => {
  it('separa rotas OIDC', () => {
    expect(isOidcPath('/.well-known/openid-configuration')).toBe(true);
    expect(isOidcPath('/oauth/token?x=1')).toBe(true);
    expect(isOidcPath('/interaction/abc')).toBe(false);
    expect(isOidcPath('/oauthx')).toBe(false);
  });
  it('produção exige https e chaves de cookie longas', () => {
    const base = {
      NODE_ENV: 'production',
      ISSUER: 'http://login.example',
      DATABASE_URL: 'postgres://x',
      COOKIE_KEYS: 'a'.repeat(40),
      OIDC_JWKS: '{}',
      CLIENT_SECRET_ENCRYPTION_KEY: 'k',
    };
    expect(() => loadEnv(base)).toThrow(/https/);
    expect(() =>
      loadEnv({ ...base, ISSUER: 'https://login.example', COOKIE_KEYS: 'short' }),
    ).toThrow();
    expect(loadEnv({ ...base, ISSUER: 'https://login.example' }).PORT).toBe(3000);
  });
});

describe('cadastro de clients', () => {
  it('recusa redirect http fora de localhost e com fragmento; cifra segredo', async () => {
    const db = await createTestDb();
    const box = new SecretBox(randomBytes(32).toString('base64'));
    const base = { applicationKey: 'academy', name: 'Academy', type: 'public' as const };
    await expect(
      createClient(
        db,
        box,
        {
          ...base,
          clientId: 'bad1',
          redirectUris: ['http://evil.example/cb'],
        },
        { allowLoopback: true },
      ),
    ).rejects.toThrow();
    await expect(
      createClient(
        db,
        box,
        {
          ...base,
          clientId: 'bad2',
          redirectUris: ['https://a.example/cb#x'],
        },
        { allowLoopback: true },
      ),
    ).rejects.toThrow();
    const out = await createClient(
      db,
      box,
      {
        ...base,
        clientId: 'academy-api',
        type: 'confidential',
        redirectUris: ['https://gamepro.academy/auth/callback'],
      },
      { allowLoopback: true },
    );
    expect(out.clientSecret).toBeTruthy();
    const rows = await db.query<{ secret_ciphertext: string }>(
      `select secret_ciphertext from oauth_clients where client_id = 'academy-api'`,
    );
    expect(rows[0]?.secret_ciphertext).not.toContain(out.clientSecret ?? '!');
    await db.close();
  });

  it('em produção sem opt-in recusa http://localhost; com opt-in aceita', async () => {
    const { loopbackRedirectsAllowed } = await import('../src/env.js');
    const { redirectUriAllowed } = await import('../src/identity/clients.js');
    expect(
      loopbackRedirectsAllowed({ NODE_ENV: 'production', ALLOW_LOOPBACK_REDIRECTS: 'false' }),
    ).toBe(false);
    expect(
      loopbackRedirectsAllowed({ NODE_ENV: 'production', ALLOW_LOOPBACK_REDIRECTS: 'true' }),
    ).toBe(true);
    expect(loopbackRedirectsAllowed({ NODE_ENV: 'test', ALLOW_LOOPBACK_REDIRECTS: 'false' })).toBe(
      true,
    );
    expect(redirectUriAllowed('http://localhost:5173/callback', false)).toBe(false);
    expect(redirectUriAllowed('http://localhost:5173/callback', true)).toBe(true);
    expect(redirectUriAllowed('http://evil.example/cb', true)).toBe(false);
    expect(redirectUriAllowed('https://id.gamepro.gg/account/callback', false)).toBe(true);
    const db = await createTestDb();
    const box = new SecretBox(randomBytes(32).toString('base64'));
    await expect(
      createClient(
        db,
        box,
        {
          clientId: 'loop',
          applicationKey: 'x1',
          name: 'X',
          type: 'public',
          redirectUris: ['http://localhost:5173/cb'],
        },
        { allowLoopback: false },
      ),
    ).rejects.toThrow();
    await db.close();
  });
});

describe('URL das migrations', () => {
  it('prefere a conexão direta e cai para DATABASE_URL quando não há', async () => {
    const { migrationDatabaseUrl } = await import('../src/db/pg.js');
    expect(
      migrationDatabaseUrl({
        DATABASE_URL: 'postgres://pooled',
        DATABASE_URL_UNPOOLED: 'postgres://direct',
      }),
    ).toBe('postgres://direct');
    expect(migrationDatabaseUrl({ DATABASE_URL: 'postgres://pooled' })).toBe('postgres://pooled');
    expect(
      migrationDatabaseUrl({ DATABASE_URL: 'postgres://pooled', DATABASE_URL_UNPOOLED: '' }),
    ).toBe('postgres://pooled');
  });
});

describe('TLS do banco', () => {
  it('carrega a CA do Supabase e recusa sslmode na URL', async () => {
    const { createPgDb, readSupabaseCa, sslFromEnv } = await import('../src/db/pg.js');
    expect(readSupabaseCa()).toContain('BEGIN CERTIFICATE');
    expect(sslFromEnv({ DATABASE_SSL: 'true', DATABASE_SSL_CA: 'supabase' }).ca).toBeTruthy();
    expect(sslFromEnv({ DATABASE_SSL: 'false', DATABASE_SSL_CA: 'supabase' })).toEqual({
      ssl: false,
    });
    expect(() => createPgDb('postgres://u:p@h/db?sslmode=require', { ssl: true })).toThrow(
      /sslmode/,
    );
  });
});
