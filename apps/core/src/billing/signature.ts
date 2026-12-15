import { createHmac, timingSafeEqual } from 'node:crypto';

/** Tolerância padrão da Stripe para o timestamp da assinatura (segundos). */
export const SIGNATURE_TOLERANCE_S = 300;

/**
 * Verifica o cabeçalho `Stripe-Signature` (`t=…,v1=…`) sobre o corpo BRUTO, como a Stripe especifica:
 * HMAC-SHA256 de `${t}.${corpo}` com o segredo do endpoint; aceita qualquer `v1` válido e qualquer um
 * dos segredos (rotação). Rejeita timestamps fora da tolerância (replay).
 */
export function verifyStripeSignature(
  rawBody: Buffer,
  header: string | undefined,
  secrets: readonly string[],
  nowSeconds: number,
  toleranceSeconds = SIGNATURE_TOLERANCE_S,
): boolean {
  if (!header || secrets.length === 0) return false;
  let timestamp: number | undefined;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    else if (key === 'v1' && /^[0-9a-f]{64}$/.test(value)) signatures.push(value);
  }
  if (timestamp === undefined || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const signedPayload = Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), rawBody]);
  for (const secret of secrets) {
    const expected = createHmac('sha256', secret).update(signedPayload).digest();
    for (const sig of signatures) {
      const given = Buffer.from(sig, 'hex');
      if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
    }
  }
  return false;
}

/** Gera um cabeçalho válido (usado em testes e no smoke com o segredo de teste). */
export function signStripePayload(rawBody: string, secret: string, timestamp: number): string {
  const sig = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}
