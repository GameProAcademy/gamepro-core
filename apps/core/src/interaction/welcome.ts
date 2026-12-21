/**
 * Cookie do link de boas-vindas: prende o token de uso único ao navegador que confirmou o link, por 10 min,
 * só nas rotas de interação. O token em si só vale uma vez (consumido no login).
 */
export const WELCOME_COOKIE = 'gp_welcome';

export function welcomeCookie(token: string, secure: boolean): string {
  return [
    `${WELCOME_COOKIE}=${token}`,
    'Path=/interaction',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=600',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearWelcomeCookie(secure: boolean): string {
  return [
    `${WELCOME_COOKIE}=`,
    'Path=/interaction',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function readWelcomeCookie(header: string | undefined): string | null {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === WELCOME_COOKIE) {
      const value = v.join('=');
      return /^[A-Za-z0-9_-]{20,64}$/.test(value) ? value : null;
    }
  }
  return null;
}
