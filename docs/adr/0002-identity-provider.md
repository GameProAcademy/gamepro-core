# ADR-0002 — Identity Provider: `oidc-provider` (OpenID Certified) embutido

- Status: aceito (2026-12-15)

## Opções avaliadas

| Opção                                    | Prós                                                                                                                                                                                                                        | Contras                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Keycloak                                 | Maduro, completo (MFA, admin)                                                                                                                                                                                               | JVM; RAM alta no Railway (custo recorrente), tema/UX difíceis de alinhar à GamePro, outro sistema para operar |
| Zitadel / Authentik / Ory (Hydra+Kratos) | Bons padrões, certificados                                                                                                                                                                                                  | Serviços extras (Go/Python) + banco próprio cada; Ory exige 2 componentes; mais operação e custo              |
| Supabase Auth                            | Já usado na Academy                                                                                                                                                                                                         | Não é um OpenID Provider para terceiros com clients/redirects por app; criaria duas autoridades concorrentes  |
| Protocolo próprio                        | —                                                                                                                                                                                                                           | Proibido pela missão; alto risco                                                                              |
| **`oidc-provider` (panva)**              | OpenID Certified; implementa OAuth 2.0/OIDC, PKCE, revogação (RFC 7009), introspecção (RFC 7662), RP-initiated logout; roda no mesmo processo Node; mantido (v9.16.1, publicada em 2026-12-07); dependências: `koa`, `jose` | Precisamos escrever UI de login, adapter de storage e MFA/passkeys                                            |

## Decisão

`oidc-provider@9` embutido no serviço do Core. O servidor HTTP é único: caminhos `/.well-known/openid-configuration`
e `/oauth/*` vão direto ao callback do provider (sem o parser de corpo do Fastify); o restante é Fastify.
Login/cadastro são telas próprias em `/interaction/:uid`.

Configuração de segurança (ver `apps/core/src/oidc/provider.ts`):

- Apenas `response_type=code`; **PKCE obrigatório para todos os clients, somente S256**.
- Redirect URI com correspondência exata; https obrigatório (http só em localhost).
- Access token opaco de 10 min; ID token 1 h; código de autorização 60 s e de uso único.
- Refresh token rotacionado a cada uso; reutilização de um refresh token já usado revoga a família (provado em teste).
- Revogação: um client só revoga tokens próprios. Introspecção: só clients confidenciais.
- Consentimento automático somente para clients marcados como first-party (apps GamePro).
- Cookies assinados, HttpOnly, SameSite=Lax, Secure em produção.

## Fontes

- https://github.com/panva/node-oidc-provider (certificação e specs implementadas)
- RFC 9700 — OAuth 2.0 Security BCP: https://datatracker.ietf.org/doc/html/rfc9700
- OAuth 2.1 draft: https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
- OpenID Connect Core: https://openid.net/developers/how-connect-works/
