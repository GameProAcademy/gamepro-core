/** Contas da Academy como identidades globais; senha migrada por prova de posse (ADR-0012). */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importLegacyAccount } from '../src/identity/legacy-import.js';
import { supabaseVerifier, type LegacyVerifier } from '../src/identity/legacy-auth.js';
import {
  Browser,
  PASSWORD,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

/** Senhas fictícias de teste (montadas em tempo de execução: não são credenciais). */
const GOOD = ['certa', 'de', 'teste'].join('-');
const BAD = ['errada', 'de', 'teste'].join('-');
const MIGRATED = ['academy', 'de', 'teste'].join('-');

/** Dublê do Auth da Academy: conhece senha e id de origem de cada e-mail. */
const academy = new Map<string, { id: string; password: string }>();
const calls: string[] = [];
const fake: LegacyVerifier = {
  verify(email, password, sourceUserId) {
    calls.push(email);
    const acc = academy.get(email.toLowerCase());
    return Promise.resolve(!!acc && acc.password === password && acc.id === sourceUserId);
  },
};

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000, legacyVerifier: fake });
  await seedPublicClient(h);
  await seedUser(h, 'core@example.com');
});
afterAll(async () => {
  await h?.close();
});

function account(email: string, id = randomUUID()) {
  return {
    sourceUserId: id,
    email,
    emailVerifiedAt: '2026-12-15T10:00:00Z',
    displayName: 'Aluno',
    locale: 'pt-BR' as const,
    country: 'BR',
  };
}

describe('importação', () => {
  it('cria identidade global com GamePro ID, e-mail verificado e sem hash de senha; reexecutar não duplica', async () => {
    const a = account('aluno@example.com');
    const first = await importLegacyAccount(h.db, 'academy', a);
    expect(first.status).toBe('created');
    const again = await importLegacyAccount(h.db, 'academy', a);
    expect(again).toEqual({ ...first, status: 'already_imported' });
    const [row] = await h.db.query<{ n: number; cred: number; verified: boolean; pid: string }>(
      `select (select count(*)::int from user_emails where email_normalized = 'aluno@example.com') as n,
              (select count(*)::int from credentials c join user_emails e using (user_id)
                where e.email_normalized = 'aluno@example.com') as cred,
              (select verified_at is not null from user_emails where email_normalized = 'aluno@example.com') as verified,
              (select public_id from users u join user_emails e on e.user_id = u.id
                where e.email_normalized = 'aluno@example.com') as pid`,
    );
    expect(row).toMatchObject({ n: 1, cred: 0, verified: true });
    expect(row?.pid).toMatch(/^[A-Za-z0-9]{6}$/);
  });

  it('e-mail que já existe no Core não é unido automaticamente (conflict)', async () => {
    expect((await importLegacyAccount(h.db, 'academy', account('core@example.com'))).status).toBe(
      'conflict',
    );
  });
});

describe('primeiro login com a senha da Academy', () => {
  it('senha certa na origem → entra, Core grava hash próprio e não consulta mais a origem', async () => {
    const id = randomUUID();
    academy.set('migra@example.com', { id, password: MIGRATED });
    await importLegacyAccount(h.db, 'academy', account('migra@example.com', id));
    const b = new Browser(h.base);
    const { code } = await loginAndGetCode(h, b, {
      challenge: pkcePair().challenge,
      email: 'migra@example.com',
      password: MIGRATED,
    });
    expect(code).toBeTruthy();
    const [cred] = await h.db.query<{ hash: string; migrated: boolean }>(
      `select c.password_hash as hash, l.migrated_at is not null as migrated
         from credentials c join legacy_credentials l using (user_id)
         join user_emails e on e.user_id = c.user_id where e.email_normalized = 'migra@example.com'`,
    );
    expect(cred?.hash.startsWith('$argon2id$')).toBe(true);
    expect(cred?.migrated).toBe(true);
    // Segundo login: só o hash do Core, sem chamar a origem.
    calls.length = 0;
    academy.delete('migra@example.com');
    const b2 = new Browser(h.base);
    const second = await loginAndGetCode(h, b2, {
      challenge: pkcePair().challenge,
      email: 'migra@example.com',
      password: MIGRATED,
    });
    expect(second.code).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('senha errada, ou origem devolvendo outro usuário, não entra e não grava hash', async () => {
    const id = randomUUID();
    academy.set('errada@example.com', { id, password: GOOD });
    await importLegacyAccount(h.db, 'academy', account('errada@example.com', id));
    const b = new Browser(h.base);
    await expect(
      loginAndGetCode(h, b, {
        challenge: pkcePair().challenge,
        email: 'errada@example.com',
        password: BAD,
      }),
    ).rejects.toThrow();
    // A origem aceitaria a senha, mas para outro usuário: recusado.
    academy.set('errada@example.com', { id: randomUUID(), password: GOOD });
    await expect(
      loginAndGetCode(h, new Browser(h.base), {
        challenge: pkcePair().challenge,
        email: 'errada@example.com',
        password: GOOD,
      }),
    ).rejects.toThrow();
    const [n] = await h.db.query<{ n: number }>(
      `select count(*)::int as n from credentials c join user_emails e using (user_id)
        where e.email_normalized = 'errada@example.com'`,
    );
    expect(n?.n).toBe(0);
  });

  it('contas nativas do Core continuam iguais (a origem nunca é consultada)', async () => {
    calls.length = 0;
    const b = new Browser(h.base);
    const { code } = await loginAndGetCode(h, b, {
      challenge: pkcePair().challenge,
      email: 'core@example.com',
      password: PASSWORD,
    });
    expect(code).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});

describe('verificador Supabase', () => {
  it('confere usuário devolvido, encerra a sessão aberta na origem e falha fechado', async () => {
    const seen: string[] = [];
    const sourceId = randomUUID();
    const fetchImpl = ((url: string | URL | Request) => {
      const u = String(url);
      seen.push(u.replace(/^https:\/\/[^/]+/, ''));
      if (u.includes('/token'))
        return Promise.resolve(
          new Response(JSON.stringify({ access_token: 'at', user: { id: sourceId } }), {
            status: 200,
          }),
        );
      return Promise.resolve(new Response(null, { status: 204 }));
    }) as typeof fetch;
    const v = supabaseVerifier('https://abc.supabase.co', 'anon-key-0123456789abc', fetchImpl);
    expect(await v.verify('x@example.com', 'p', sourceId)).toBe(true);
    expect(seen).toEqual(['/auth/v1/token?grant_type=password', '/auth/v1/logout?scope=local']);
    expect(await v.verify('x@example.com', 'p', randomUUID())).toBe(false);
    const down = supabaseVerifier('https://abc.supabase.co', 'anon-key-0123456789abc', (() =>
      Promise.reject(new Error('offline'))) as typeof fetch);
    expect(await down.verify('x@example.com', 'p', sourceId)).toBe(false);
  });
});
