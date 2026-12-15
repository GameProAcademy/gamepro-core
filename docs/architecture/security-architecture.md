# Segurança — modelo de ameaças inicial (GamePro ID)

| Ameaça                                   | Controle                                                                       | Evidência                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Interceptação de code                    | PKCE S256 obrigatório; code 60 s, uso único                                    | `oidc.test.ts`: sem challenge, `plain`, verifier errado, replay |
| Open redirect                            | Redirect URI exata; https (http só localhost); sem fragmento                   | `oidc.test.ts`, `units.test.ts`                                 |
| Token substitution                       | code vinculado ao client                                                       | `oidc.test.ts`                                                  |
| Roubo de refresh token                   | Rotação + detecção de reuso (revoga a família)                                 | `oidc.test.ts`                                                  |
| Token após suspensão/revogação           | Access token opaco consultado no banco                                         | `oidc.test.ts`                                                  |
| CSRF de login                            | Cookie de interação ligado ao uid, SameSite=Lax                                | `interaction.test.ts`                                           |
| CSRF/replay no callback do app           | `state` e `nonce` verificados no SDK                                           | `sdk.test.ts`                                                   |
| XSS                                      | Escape de todo valor refletido; CSP `default-src 'none'`, sem scripts          | `interaction.test.ts`                                           |
| Enumeração de contas                     | Mesma mensagem e custo no login                                                | `interaction.test.ts` (cadastro: ver ADR-0003)                  |
| Força bruta / credential stuffing        | Rate limit por IP; Argon2id                                                    | configurado; teste de carga pendente (Fase 8)                   |
| Exposição do banco via Supabase Data API | RLS em todas as tabelas, sem políticas; revogação de anon/authenticated        | `database.test.ts`                                              |
| Vazamento de segredos                    | gitleaks no CI; logs redigem `authorization`/`cookie`; client secrets cifrados | CI, `units.test.ts`                                             |

Pendente (Fases 2 e 8): MFA obrigatório para administradores, detecção de login suspeito, HIBP,
store compartilhado de rate limit, rotação de chaves de assinatura documentada e testada.
