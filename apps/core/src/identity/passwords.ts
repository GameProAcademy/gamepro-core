import { hash, verify } from '@node-rs/argon2';

// Argon2id com parâmetros mínimos recomendados pela OWASP (19 MiB, t=2, p=1). Ver ADR-0003.
const OPTIONS = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** Executa uma verificação equivalente quando a conta não existe, para não vazar existência por tempo. */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummy ??= hashPassword('gamepro-dummy-password-for-timing');
  await verifyPassword(await dummy, password);
}
