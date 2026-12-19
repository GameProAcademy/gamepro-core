import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Db } from '../db/db.js';
import { one } from '../db/db.js';

/**
 * Foto global do perfil. O arquivo enviado nunca é guardado como veio: o tipo é conferido pelos bytes
 * (não pelo nome nem pelo content-type), a imagem é decodificada, girada pela orientação EXIF, recortada em
 * quadrado de 256 px e regravada em WebP sem nenhum metadado (EXIF, GPS, ICC). O nome é o GamePro ID +
 * versão por hash; não há nome de arquivo do usuário em lugar nenhum.
 */

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const SIZE = 256;

export type AvatarError = 'invalid' | 'too_large';

function sniff(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

/** Processa a imagem enviada. Devolve o WebP final ou o motivo da recusa. */
export async function processAvatar(input: Buffer): Promise<Buffer | AvatarError> {
  if (input.length > AVATAR_MAX_BYTES) return 'too_large';
  const kind = sniff(input);
  if (!kind) return 'invalid';
  try {
    const img = sharp(input, { failOn: 'error', limitInputPixels: 40_000_000, animated: false });
    const meta = await img.metadata();
    if (meta.format !== kind && !(kind === 'jpeg' && meta.format === 'jpeg')) return 'invalid';
    return await img
      .rotate()
      .resize(SIZE, SIZE, { fit: 'cover', position: 'attention' })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return 'invalid';
  }
}

export async function saveAvatar(db: Db, userId: string, webp: Buffer): Promise<string> {
  const etag = createHash('sha256').update(webp).digest('hex').slice(0, 16);
  await db.query(
    `insert into user_avatars (user_id, content, mime, etag) values ($1, decode($2, 'hex'), 'image/webp', $3)
     on conflict (user_id) do update set content = excluded.content, etag = excluded.etag, updated_at = now()`,
    [userId, webp.toString('hex'), etag],
  );
  return etag;
}

export async function removeAvatar(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query('delete from user_avatars where user_id = $1 returning user_id', [
    userId,
  ]);
  return rows.length > 0;
}

export async function avatarEtag(db: Db, userId: string): Promise<string | null> {
  const row = await one<{ etag: string }>(db, 'select etag from user_avatars where user_id = $1', [
    userId,
  ]);
  return row?.etag ?? null;
}

/** URL pública e versionada (claim `picture`). */
export function avatarUrl(issuer: string, publicId: string, etag: string): string {
  return `${issuer}/avatars/${encodeURIComponent(publicId)}.webp?v=${etag}`;
}

export async function avatarByPublicId(
  db: Db,
  publicId: string,
): Promise<{ content: Buffer; etag: string } | null> {
  const row = await one<{ hex: string; etag: string }>(
    db,
    `select encode(a.content, 'hex') as hex, a.etag from user_avatars a join users u on u.id = a.user_id
      where u.public_id = $1 and u.status = 'active'`,
    [publicId],
  );
  return row ? { content: Buffer.from(row.hex, 'hex'), etag: row.etag } : null;
}
