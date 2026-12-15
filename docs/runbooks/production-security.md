# Runbook — segurança de produção

| Controle                 | Estado no código (15/12/2026)                                                                                     | Arquivo                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| HTTPS obrigatório        | `ISSUER` precisa ser https com `NODE_ENV=production` (falha no boot)                                              | `apps/core/src/env.ts`                       |
| Redirect URIs            | só https em produção; `http://localhost` só com `ALLOW_LOOPBACK_REDIRECTS=true` (não usar em produção)            | `identity/clients.ts`, `oidc/adapter.ts`     |
| PKCE                     | obrigatório, só S256; só `response_type=code`                                                                     | `oidc/provider.ts`                           |
| Tokens                   | access opaco 10 min; refresh 30 d com rotação e detecção de reuso; tokens guardados só como SHA-256 (ADR-0007)    | `oidc/provider.ts`, `oidc/adapter.ts`        |
| Cookies                  | assinados, HttpOnly, SameSite=Lax, Secure em produção                                                             | `oidc/provider.ts`                           |
| Headers                  | Helmet: CSP `default-src 'none'` sem inline, HSTS em produção (1 ano, sem preload), frame-ancestors none          | `app.ts`                                     |
| CORS                     | só nos endpoints OIDC, para origens de redirect registradas; fontes com `*` (públicas)                            | `oidc/provider.ts`, `app.ts`                 |
| Brute force / rate limit | login 10/min, cadastro 5/min, recuperação 5/min, link 5/min por IP; Argon2id; resposta anti-enumeração            | `interaction/routes.ts`, `account/routes.ts` |
| MFA                      | código por e-mail, HMAC, 10 min, 5 tentativas, 5/h, preso à interação                                             | `identity/mfa.ts`                            |
| Logs                     | sem `authorization`, `cookie` nem query string                                                                    | `app.ts`                                     |
| Banco                    | RLS em todas as tabelas, sem Data API, role sem superuser/bypassrls; TLS verificado (Neon: CA do sistema)         | `db/migrations/0002_*`, `db/pg.ts`           |
| IP do cliente            | o rate limit usa o IP real: valores forjados em `X-Forwarded-For` não aparecem na auditoria (testado em produção) | `app.ts` (`trustProxy`)                      |
| Readiness                | 503 se o banco não tiver as migrations do build                                                                   | `app.ts`                                     |
| E-mail                   | `outbox` não envia nada; SMTP só com `SMTP_URL` + `MAIL_FROM`                                                     | `mail/outbox.ts`                             |

## Antes de abrir para usuários reais

- [ ] Certificado de `hub.gamepro.gg` emitido (o `ISSUER` definitivo já está configurado).
- [ ] Provedor de e-mail com SPF, DKIM e DMARC no domínio **remetente** (não é `hub.gamepro.gg`).
- [ ] Backup do banco de produção decidido e restauração testada.
- [ ] Admin com RBAC e MFA obrigatória (ainda não implementado).
- [ ] Alertas de erro/latência (observabilidade da Fase 9).
