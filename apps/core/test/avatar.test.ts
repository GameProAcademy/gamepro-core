/** Foto global do perfil: upload validado e regravado, URL pública versionada e claim `picture`. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  REDIRECT,
  loginAndGetCode,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  tokenRequest,
  type Harness,
} from './harness.js';
import { createClient } from '../src/identity/clients.js';

let h: Harness;
let b: Browser;
let publicId = '';

async function png(w: number, h2: number): Promise<Buffer> {
  return sharp({ create: { width: w, height: h2, channels: 3, background: '#76ff03' } })
    .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-owner' } } })
    .png()
    .toBuffer();
}
function upload(body: Buffer, type: string, origin = h.base) {
  return b.request('/account/avatar', {
    method: 'POST',
    headers: { 'content-type': type, origin },
    body: new Uint8Array(body),
  });
}

beforeAll(async () => {
  h = await startHarness({ loginRateLimit: 1000 });
  await seedPublicClient(h);
  const id = await seedUser(h, 'player@example.com');
  const [u] = await h.db.query<{ public_id: string }>('select public_id from users where id = $1', [
    id,
  ]);
  publicId = u?.public_id ?? '';
  b = new Browser(h.base);
  await loginAndGetCode(h, b, { challenge: pkcePair().challenge });
});
afterAll(async () => {
  await h?.close();
});

describe('upload', () => {
  it('aceita PNG, regrava em WebP 256×256 sem metadados e mostra no hexágono do painel', async () => {
    const res = await upload(await png(800, 500), 'image/png');
    expect(res.status).toBe(200);
    const { picture } = (await res.json()) as { picture: string };
    expect(picture).toMatch(new RegExp(`/avatars/${publicId}\\.webp\\?v=[0-9a-f]{16}$`));
    const img = await fetch(picture);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(img.headers.get('cache-control')).toContain('immutable');
    const out = Buffer.from(await img.arrayBuffer());
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect(meta.exif).toBeUndefined();
    expect(out.includes(Buffer.from('secret-gps-owner'))).toBe(false);
    const html = await (await b.request('/account?lang=pt-BR')).text();
    expect(html).toContain('has-photo');
    // Âncora usada pelo botão "Alterar foto" das plataformas (…/account#foto).
    expect(html).toContain('<section class="card-block hud-card" id="foto">');
    expect(html).toContain(`/avatars/${publicId}.webp?v=`);
  });

  it('recusa arquivo que não é imagem (mesmo com content-type de imagem), imagem acima de 5 MB e outra origem', async () => {
    expect((await upload(Buffer.from('<svg onload=alert(1)>'), 'image/png')).status).toBe(415);
    const big = Buffer.concat([await png(10, 10), Buffer.alloc(5 * 1024 * 1024)]);
    expect([413, 415]).toContain((await upload(big, 'image/png')).status);
    expect((await upload(await png(10, 10), 'image/png', 'https://evil.example')).status).toBe(403);
  });

  it('sem sessão não envia foto', async () => {
    const anon = new Browser(h.base);
    const res = await anon.request('/account/avatar', {
      method: 'POST',
      headers: { 'content-type': 'image/png', origin: h.base },
      body: new Uint8Array(await png(10, 10)),
    });
    expect(res.status).not.toBe(200);
  });
});

describe('troca feita em uma plataforma', () => {
  const LOBBY = 'http://localhost:4600';
  const heard: { url: string; body: string }[] = [];
  let ear: Server;
  const send = (browser: Browser, headers: Record<string, string>, path = '/account/avatar') =>
    browser.request(path, {
      method: 'POST',
      headers: {
        origin: LOBBY,
        'sec-fetch-site': 'same-site',
        'x-gamepro-id': publicId,
        // Outro endereço: o limite de 10 por minuto já foi gasto em parte pelos testes de cima.
        'x-forwarded-for': '203.0.113.7',
        ...headers,
      },
      ...(path.endsWith('/delete') ? {} : { body: new Uint8Array(shot) }),
    });
  const image = { 'content-type': 'image/png' };
  let shot: Buffer;

  beforeAll(async () => {
    shot = await png(300, 300);
    ear = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        heard.push({ url: req.url ?? '', body });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => ear.listen(0, '127.0.0.1', r));
    await createClient(
      h.db,
      h.box,
      {
        clientId: 'gamepro-lobby-web',
        applicationKey: 'lobby',
        name: 'Lobby',
        type: 'public',
        redirectUris: [`${LOBBY}/auth/callback`],
        postLogoutRedirectUris: [`${LOBBY}/`],
        backchannelLogoutUri: `http://localhost:${(ear.address() as AddressInfo).port}/auth/backchannel-logout`,
      },
      { allowLoopback: true },
    );
  });
  afterAll(() => new Promise((r) => ear.close(r)));

  it('aceita da origem do Lobby, com a mesma pessoa, e avisa o Lobby', async () => {
    const pre = await fetch(`${h.base}/account/avatar`, {
      method: 'OPTIONS',
      headers: { origin: LOBBY, 'access-control-request-method': 'POST' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(LOBBY);
    expect(pre.headers.get('access-control-allow-credentials')).toBe('true');
    const res = await send(b, image);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(LOBBY);
    await expect.poll(() => heard.length).toBe(1);
    expect(heard[0]).toEqual({
      url: '/auth/profile-changed',
      body: JSON.stringify({ gamepro_id: publicId }),
    });
    const gone = await send(b, {}, '/account/avatar/delete');
    expect(gone.status).toBe(200);
    expect(await gone.json()).toEqual({ ok: true });
    await expect.poll(() => heard.length).toBe(2);
    expect((await fetch(`${h.base}/avatars/${publicId}.webp`)).status).toBe(404);
  });

  it('recusa outra pessoa, sem sessão, outra origem, outro site e client desligado', async () => {
    expect((await send(b, { ...image, 'x-gamepro-id': 'ZZZZZZ' })).status).toBe(409);
    const anon = await send(new Browser(h.base), image);
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: 'login_required' });
    const evil = await send(b, { ...image, origin: 'https://evil.example' });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    expect((await send(b, { ...image, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    // O resto da conta continua fechado para as plataformas.
    const other = await fetch(`${h.base}/account/profile/names`, {
      method: 'OPTIONS',
      headers: { origin: LOBBY, 'access-control-request-method': 'POST' },
    });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    await h.db.query(
      `update oauth_clients set status = 'disabled' where client_id = 'gamepro-lobby-web'`,
    );
    expect((await send(b, image)).status).toBe(403);
    expect((await fetch(`${h.base}/avatars/${publicId}.webp`)).status).toBe(404);
    // Volta a foto para os testes seguintes.
    expect((await upload(shot, 'image/png')).status).toBe(200);
  });
});

describe('claim picture', () => {
  it('os produtos recebem a mesma URL no userinfo (escopo profile)', async () => {
    const browser = new Browser(h.base);
    const { verifier, challenge } = pkcePair();
    const { code } = await loginAndGetCode(h, browser, { challenge });
    const tok = (await (
      await tokenRequest(h, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        client_id: 'cs2pro-web',
        code_verifier: verifier,
      })
    ).json()) as { access_token: string };
    const info = (await (
      await fetch(`${h.base}/oauth/userinfo`, {
        headers: { authorization: `Bearer ${tok.access_token}` },
      })
    ).json()) as { picture?: string };
    expect(info.picture).toMatch(new RegExp(`^${h.base}/avatars/${publicId}\\.webp\\?v=`));
  });

  it('remover a foto tira a URL e o arquivo deixa de existir', async () => {
    const res = await b.request('/account/avatar/delete', {
      method: 'POST',
      headers: { origin: h.base, 'content-type': 'application/x-www-form-urlencoded' },
      body: '',
    });
    expect(res.status).toBe(303);
    expect((await fetch(`${h.base}/avatars/${publicId}.webp`)).status).toBe(404);
    const html = await (await b.request('/account?lang=pt-BR')).text();
    expect(html).not.toContain('has-photo');
  });
});

describe('script do site', () => {
  it('/assets/id.js é JavaScript válido (upload da foto e seleção em massa incluídos)', async () => {
    const { ID_JS } = await import('../src/ui/script.js');
    expect(() => new Function(ID_JS)).not.toThrow();
    expect(ID_JS).toContain('data-avatar-upload');
    expect(ID_JS).toContain('data-select-all');
  });
});
