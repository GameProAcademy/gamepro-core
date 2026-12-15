# Integrando um app ao GamePro ID

1. Um administrador cadastra o app como OAuth client (hoje via CLI; Admin na Fase 6):
   `pnpm --filter @gamepro/core cli clients:create --id academy-web --app academy --name "GamePro Academy" --type public --redirect https://gamepro.academy/auth/callback`
   - `public` para SPA/mobile (PKCE, sem segredo); `confidential` para backend (segredo exibido uma única vez).
2. O app usa `@gamepro/id-sdk`:
   ```ts
   const id = createGameProId({
     issuer: 'https://login.gamepro.network',
     clientId: 'academy-web',
     redirectUri,
   });
   const login = await id.startLogin({ uiLocales: 'pt-BR' }); // guarde state, nonce, codeVerifier
   // no callback:
   const { tokens, claims } = await id.handleCallback(location.href, saved);
   ```
3. Vincule a conta local por `iss + claims.sub` (nunca por e-mail).
4. Direitos de acesso: `GET /v1/entitlements/me` (Fase 3) — nunca a partir do token ou do navegador.

Planos por app: Academy (Supabase Auth próprio → login federado via GamePro ID, Fase 7), CS2 PRO
(banco Lovable Cloud intocado; PR no repositório GitHub + publicação pelo dono), Community (repositório futuro).
