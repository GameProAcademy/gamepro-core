/**
 * Migração de senha por prova de posse (ADR-0012). Contas importadas da Academy chegam ao Core sem hash: no
 * primeiro login, a senha digitada é conferida no Supabase Auth da Academy (`grant_type=password`). Se o Auth
 * de origem aceitar e o usuário devolvido for exatamente o importado, o Core grava o próprio hash Argon2id e
 * deixa de consultar a origem. Nenhum hash sai de um banco para outro e nenhum e-mail é enviado.
 */

export interface LegacyVerifier {
  /** `true` só quando a origem aceita a senha e devolve o mesmo usuário importado. */
  verify(email: string, password: string, sourceUserId: string): Promise<boolean>;
}

/**
 * Verificador do Supabase Auth. `anonKey` é a chave publicável do projeto (não é segredo). A sessão aberta na
 * origem para a conferência é encerrada logo em seguida.
 */
export function supabaseVerifier(
  baseUrl: string,
  anonKey: string,
  fetchImpl: typeof fetch = fetch,
): LegacyVerifier {
  const origin = new URL(baseUrl).origin;
  return {
    async verify(email, password, sourceUserId) {
      let res: Response;
      try {
        res = await fetchImpl(`${origin}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { apikey: anonKey, 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        return false;
      }
      if (res.status !== 200) return false;
      const body = (await res.json().catch(() => null)) as {
        access_token?: string;
        user?: { id?: string };
      } | null;
      const ok = body?.user?.id === sourceUserId;
      if (body?.access_token) {
        await fetchImpl(`${origin}/auth/v1/logout?scope=local`, {
          method: 'POST',
          headers: { apikey: anonKey, authorization: `Bearer ${body.access_token}` },
          signal: AbortSignal.timeout(5000),
        }).catch(() => undefined);
      }
      return ok;
    },
  };
}
