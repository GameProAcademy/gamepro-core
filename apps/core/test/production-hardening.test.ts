import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createClient } from '../src/identity/clients.js';
import { SecretBox } from '../src/lib/secret-box.js';
import { createAdapterClass } from '../src/oidc/adapter.js';
import { startHarness, type Harness } from './harness.js';
import { MIGRATIONS_DIR, createTestDb } from './pglite.js';

const cleanup: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanup) await c();
});

describe('readiness exige todas as migrations do build', () => {
  it('banco sem a migration mais nova → 503 migrations_pending; /health continua 200', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mig-'));
    for (const f of await readdir(MIGRATIONS_DIR))
      await copyFile(join(MIGRATIONS_DIR, f), join(dir, f));
    // Build "mais novo" que o banco: conhece uma migration que o pre-deploy não aplicou.
    await writeFile(join(dir, '9999_future_change.sql'), 'select 1;');
    const h: Harness = await startHarness({ migrationsDir: dir });
    cleanup.push(async () => {
      await h.close();
      await rm(dir, { recursive: true, force: true });
    });
    const ready = await fetch(`${h.base}/ready`);
    expect(ready.status).toBe(503);
    expect(await ready.json()).toEqual({ status: 'migrations_pending' });
    expect((await fetch(`${h.base}/health`)).status).toBe(200);
  });
});

describe('redirect http em produção', () => {
  it('sem opt-in o adapter não oferece redirect loopback; client só-loopback deixa de existir', async () => {
    const db = await createTestDb();
    cleanup.push(() => db.close());
    const box = new SecretBox(randomBytes(32).toString('base64'));
    await createClient(
      db,
      box,
      {
        clientId: 'mixed',
        applicationKey: 'mixed',
        name: 'Mixed',
        type: 'public',
        redirectUris: ['https://app.example/cb', 'http://localhost:5173/cb'],
        postLogoutRedirectUris: ['https://app.example/', 'http://localhost:5173/'],
      },
      { allowLoopback: true },
    );
    await createClient(
      db,
      box,
      {
        clientId: 'loop-only',
        applicationKey: 'loop',
        name: 'Loop',
        type: 'public',
        redirectUris: ['http://localhost:5173/cb'],
      },
      { allowLoopback: true },
    );
    const Prod = createAdapterClass(db, box, { allowLoopback: false });
    const prod = new Prod('Client');
    const mixed = await prod.find('mixed');
    expect(mixed?.redirect_uris).toEqual(['https://app.example/cb']);
    expect(mixed?.post_logout_redirect_uris).toEqual(['https://app.example/']);
    expect(await prod.find('loop-only')).toBeUndefined();

    const Staging = createAdapterClass(db, box, { allowLoopback: true });
    expect((await new Staging('Client').find('loop-only'))?.redirect_uris).toEqual([
      'http://localhost:5173/cb',
    ]);
  });
});
