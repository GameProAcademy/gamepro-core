# Auditoria do estado — 2026-12-15 (após merge do PR #3)

Separação estrita: **[STAGING]** = verificado no ambiente publicado; **[LOCAL]** = suíte de testes local/CI;
**[HIPÓTESE]** = não comprovado.

## Fatos comprovados

| Item                 | Resultado                                                                                                                 | Evidência                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `main`               | `09304c6` (merge do PR #3)                                                                                                | GitHub, PR #3 `merged=true`                               |
| Gates do PR #3       | quality, migrations-postgres, secrets = success                                                                           | check-runs de `e92e9b8`                                   |
| Deploy               | `d767bd08` SUCCESS, commit `09304c6`, us-east4                                                                            | Railway `list-deployments`                                |
| Config do serviço    | build, pre-deploy de migrations, start, health check `/ready` 60 s, ON_FAILURE×5, IPv6                                    | Railway `describe-service`                                |
| Variáveis (só nomes) | CLIENT_SECRET_ENCRYPTION_KEY, COOKIE_KEYS, DATABASE_SSL, DATABASE_SSL_CA, DATABASE_URL, ISSUER, NODE_ENV, OIDC_JWKS, PORT | Railway `describe-service` (valores não lidos)            |
| Migrations           | 0001, 0002                                                                                                                | `schema_migrations` no Supabase `cmnzbrvyxocsesmklwgw`    |
| RLS                  | nenhuma tabela de `public` sem RLS                                                                                        | `pg_class.relrowsecurity`                                 |
| `/health`, `/ready`  | 200 / 200                                                                                                                 | [STAGING] curl                                            |
| Discovery            | issuer = URL do staging; PKCE só `S256`; só `response_type=code`                                                          | [STAGING] curl                                            |
| JWKS                 | 1 chave, 0 campos privados                                                                                                | [STAGING] curl                                            |
| Fluxo OIDC completo  | 14/14 PASS                                                                                                                | [STAGING] `scripts/smoke-staging.ts` no deploy `d767bd08` |
| Suíte                | 44 testes (inclui PKCE, replay, rotação, rate limit 429)                                                                  | [LOCAL] `pnpm verify`; [CI]                               |

## Achado novo (corrigido no PR #4)

**Tokens bearer em claro no banco.** No adapter OIDC (`apps/core/src/oidc/adapter.ts`, PR #1), a chave
primária de `oidc_payloads` era o próprio valor do token. Verificado no staging: `payload->>'jti' = id`, ids de
43 caracteres. Para `AccessToken`, `RefreshToken` e `AuthorizationCode`, quem lê a tabela obtém credenciais
utilizáveis. Correção: ADR-0007 (hash SHA-256 do id; `jti` não é gravado). Teste local prova que nenhum
code/access/refresh token aparece no dump da tabela; mutação que desliga o hash faz o teste falhar.
Impacto da implantação: tokens emitidos antes do deploy deixam de ser encontrados (só staging; usuários
refazem login). Sessões (`Session`) não mudam: o cookie de sessão é assinado com `COOKIE_KEYS`, que não
está no banco.

## Análise do grant `core_app` → `postgres`

**Comando executado (2026-12-15, pelo Claude via MCP do Supabase):**
`grant core_app to postgres with set true, inherit false;`

**Motivo.** As tabelas pertencem a `core_app` (criadas pelo pre-deploy). O papel `postgres`, usado pelo painel
SQL e pelo MCP, recebeu `permission denied` ao inserir o client `staging-smoke`. O grant permite
`set local role core_app` dentro de uma transação.

**Estado efetivo verificado em `pg_auth_members`:**

| membro   | concedido por                                          | ADMIN | INHERIT | SET   |
| -------- | ------------------------------------------------------ | ----- | ------- | ----- |
| postgres | supabase_admin (automático na criação do papel, PG16+) | true  | false   | false |
| postgres | postgres (o grant acima)                               | false | false   | true  |

Atributos: `postgres` tem `CREATEROLE` e `BYPASSRLS` (padrão Supabase); `core_app` não tem superuser,
createrole nem bypassrls, limite de 20 conexões.

**O que o grant permite.** Qualquer sessão como `postgres` pode executar `SET ROLE core_app` e então ler e
escrever todas as tabelas do Core: hashes Argon2id, e-mails, auditoria e `oidc_payloads`. Com `INHERIT false`,
nada disso vale sem o `SET ROLE` explícito.

**Ampliou o privilégio efetivo?** Não, para quem controla `postgres`. Antes do grant, `postgres` já tinha
ADMIN sobre `core_app` (concedido pelo Supabase) e `CREATEROLE`, o que lhe permitia conceder a si mesmo o
SET ou trocar a senha de `core_app` a qualquer momento. O grant remove um atrito, mas não cria capacidade
nova. Conclusão: num projeto Supabase, quem tem o painel ou a senha do `postgres` é dono de fato do banco
do Core. Essa é a fronteira real de confiança.

**É necessário?** Só para operação manual por SQL (cadastrar clients, consultas de suporte). O próprio app não
depende dele.

**Alternativa de menor privilégio (proposta, ainda não aplicada):**

1. Criar o papel `core_ops` (`NOLOGIN`), feito pelo `postgres`, porque `core_app` não tem CREATEROLE.
2. Migration `0004_ops_role.sql` executada por `core_app`: se `core_ops` existir, conceder `SELECT` em
   `users`, `user_profiles`, `user_emails`, `oauth_clients` e `audit_logs`, mais `INSERT`/`UPDATE` em
   `oauth_clients`. **Sem** acesso a `credentials` e `oidc_payloads`. Criar políticas RLS para `core_ops`
   nessas tabelas, já que ele não é dono e o RLS se aplica.
3. `grant core_ops to postgres with set true, inherit false;` e então
   `revoke core_app from postgres;`. Isso remove só a linha concedida por `postgres`; a de ADMIN do
   `supabase_admin` permanece, por desenho do Supabase.
4. Médio prazo: cadastro de clients pelo GamePro Admin (Fase 6), autenticado, com RBAC e auditoria, sem SQL
   manual.

Efeitos: nenhum no app (que conecta como `core_app`). Operação manual passa a usar `set local role core_ops`.
Reversível com um `grant`.

## Evidência ausente / hipóteses

- [HIPÓTESE] O limite de 20 conexões de `core_app` comporta o pool (10) e o pre-deploy em paralelo; não
  medido sob carga.
- Não há backup testado do Supabase do Core (plano free: backups diários sem PITR; restauração não testada).

## Validação em staging após PRs #4–#6 (deploy `aecee0e3`, commit `c9cbca9`)

Todos os itens abaixo são **[STAGING]** (ambiente publicado, banco real do Core), não testes locais.

| Verificação                      | Resultado                                                                                                            | Evidência                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Migrations                       | 0001, 0002, 0003                                                                                                     | `schema_migrations`                                   |
| RLS                              | nenhuma tabela sem RLS (inclui `one_time_tokens`, `email_outbox`)                                                    | `pg_class.relrowsecurity`                             |
| Assets do design system          | `/assets/id.css` text/css 200; fonte `chakra-petch-700-latin.woff2` font/woff2 200                                   | curl                                                  |
| Fluxo OIDC                       | 14/14 PASS                                                                                                           | `scripts/smoke-staging.ts`                            |
| Hash de tokens (ADR-0007)        | AccessToken, RefreshToken e AuthorizationCode ativos: todos `sha256:…`, nenhum `jti` gravado                         | SQL com sessão ativa de `acct-b63dff83@example.com`   |
| Cadastro → e-mail de verificação | 1 mensagem `verify_email`, locale `es`, status `held`                                                                | `email_outbox`                                        |
| Verificação                      | GET 200 sem consumir; POST 200; replay 400; `verified_at` preenchido                                                 | `scripts/smoke-staging-account.ts` stage=verify + SQL |
| Recuperação sem enumeração       | resposta idêntica com e sem conta; 0 e-mails para o inexistente                                                      | stage=forgot + SQL                                    |
| Troca de senha                   | senha fraca 422 sem consumir; troca 200; access token 401; refresh 400; replay 400; 0 linhas OIDC restantes da conta | stage=reset + SQL                                     |
| Aviso "senha alterada"           | `password_changed` enfileirado                                                                                       | `email_outbox`                                        |
| Nenhum e-mail real enviado       | 0 mensagens com status diferente de `held`                                                                           | `email_outbox`                                        |
| Auditoria                        | `auth.register`, `account.email_verified`, `account.password_reset_requested`, `account.password_reset`              | `audit_logs`                                          |

Contas de teste criadas no staging: `smoke-…@example.com` (smoke OIDC) e `acct-b63dff83@example.com`
(domínio reservado `example.com`; nenhum e-mail sai do outbox).

## Validação em staging após PRs #8–#9 (deploy `4fb9c433`, commit `3ef6f98`)

Merges #8 e #9 feitos pelo Claude com aprovação geral do dono registrada na conversa em 15/12/2026 08:40
(BRT). Todos os itens são **[STAGING]**. Contas de teste: `mfa-a5508a78@example.com` (com MFA) e
`link-a5508a78@example.com` (sem MFA), senhas aleatórias só na memória do script.

| Verificação                | Resultado                                                                                                                                             | Evidência                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Migrations                 | 0001–0004; nenhuma tabela sem RLS (inclui `mfa_challenges`); client `gamepro-account` criado no boot                                                  | `schema_migrations`, `pg_tables`          |
| Fluxo OIDC (regressão)     | 14/14 PASS                                                                                                                                            | `scripts/smoke-staging.ts`                |
| Painel da conta            | `/account` sem sessão → login; com SSO 200 com o e-mail; `/account/security` 200; Origin externo 403                                                  | `scripts/smoke-staging-mfa.ts`            |
| Ativação da MFA            | sem e-mail verificado 422; código errado 401; certo 200; reuso 401; aviso `mfa_enabled` enfileirado                                                   | script + `email_outbox`                   |
| Login com MFA              | senha → tela do código (e-mail mascarado); sem cookie 400; errado 401; certo conclui; `amr` `["pwd","otp"]`                                           | script                                    |
| Código guardado            | só `code_hmac`; 0 linhas de `mfa_challenges` contendo os códigos usados                                                                               | SQL                                       |
| Link para conta com MFA    | nenhum `login_link` gerado para a conta com MFA                                                                                                       | `email_outbox`                            |
| Autologin por link         | link preso à interação; GET 200 sem consumir; outro navegador 400 (`denied` auditado); certo entra com `amr` `["email"]`; replay 400; token consumido | script + `one_time_tokens` + `audit_logs` |
| Nenhum e-mail real enviado | 11/11 mensagens `held`                                                                                                                                | `email_outbox`                            |
| Auditoria                  | `account.mfa_enable`, `auth.mfa_code_sent`, `auth.mfa_verify`, `auth.login_link_requested`, `auth.login_link_used` (success/denied)                   | `audit_logs`                              |

**Defeitos achados na validação (22/24 na primeira rodada):**

1. **[PROVADO, corrigido no PR `fix/id-register-amr`]** O cadastro concluía o login sem `amr`
   (`apps/core/src/interaction/routes.ts`, `finish` do `/register`); os outros três caminhos já informavam.
   Teste novo falha sem a correção (mutação conferida).
2. **[ERRO DO SCRIPT, corrigido]** A comparação anti-enumeração do link usava, para o e-mail inexistente, um
   navegador sem interação (400 por definição). Agora cada pedido tem a sua interação e o HTML é comparado
   inteiro, descontando o id da interação.

**Revalidação após o PR #10** (deploy `c903e078`, commit `4971151`): `smoke-staging-mfa.ts` **24/24 PASS**
com contas novas `mfa-27ada7a1@example.com` e `link-27ada7a1@example.com` (cadastro com `amr` `["pwd"]`;
resposta do pedido de link idêntica em status e HTML para conta com MFA, sem MFA e inexistente, 200/200/200;
`login_link` gerado só para a conta sem MFA). `email_outbox`: 17 mensagens, 0 com status diferente de `held`.

## Produção (Neon + Railway), 15/12/2026

Deploy `aa22a099` (commit `7bcac74`), serviço `core-production`, ambiente `production`. Testes pela URL
temporária `https://core-production-production-cc3ed162.up.railway.app`. Todos **[PRODUÇÃO]**.

| Verificação                 | Resultado                                                                                                                                     | Evidência                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Migrations                  | 0001–0004 aplicadas pelo pre-deploy (log: `Aplicadas: 0001…, 0004…`)                                                                          | log do deploy + `schema_migrations` |
| Schema                      | 11 tabelas, RLS em todas, 0 policies, dono `core_app`, 0 grants a outras roles; 24 índices; 46 constraints; só `plpgsql`                      | SQL no Neon                         |
| Role `core_app`             | sem superuser/createdb/createrole/replication/bypassrls, `noinherit`, limite 20, sem membership                                               | `pg_roles`, `pg_auth_members`       |
| Health/readiness            | `/health` 200, `/ready` 200                                                                                                                   | curl                                |
| Discovery/JWKS              | issuer `https://hub.gamepro.gg`; PKCE só `S256`; `response_types` só `code`; JWKS sem campos privados; `kid` diferente do staging             | curl                                |
| OIDC                        | 14/14 (cadastro, code+PKCE, ID token com `iss` fixo, userinfo, rotação e reuso de refresh, replay de code, sem PKCE, redirect não registrada) | `smoke-staging.ts`                  |
| Painel, MFA, autologin      | 24/24                                                                                                                                         | `smoke-staging-mfa.ts`              |
| Redirect `http://localhost` | registrado no banco para o client de teste e mesmo assim recusado (400)                                                                       | curl                                |
| Cookies                     | `secure; httponly; samesite=lax`                                                                                                              | `set-cookie`                        |
| Headers                     | CSP sem inline, HSTS (1 ano, sem preload), `frame-ancestors 'none'`, nosniff, `no-referrer`                                                   | curl                                |
| HTTP em claro               | 301 para https                                                                                                                                | curl                                |
| CORS                        | POST `/oauth/token`: origem não registrada sem ACAO; origem do redirect registrado com ACAO                                                   | curl                                |
| Rate limit                  | máx. 10 falhas de login por IP real por minuto, depois 429; valores forjados em `X-Forwarded-For` nunca aparecem em `audit_logs.ip`           | sonda + SQL                         |
| Cold start                  | compute suspenso → 1ª `/ready` em ~1,0 s; pool reconectou sem erro                                                                            | curl                                |
| Carga moderada              | 300 requisições, 10 em paralelo: 300×200 em 5 s; p50 47 ms, p95 958 ms, máx. 1,1 s (inclui a saída da workspace)                              | script local                        |
| E-mail                      | 8 mensagens no outbox, 0 enviadas                                                                                                             | SQL                                 |

**Fatos × hipóteses**

- [FATO] TLS cliente: `ssl` + `rejectUnauthorized: true` (`apps/core/src/db/pg.ts`). [FATO, documentação do
  Neon] o Neon exige TLS e o proxy dele o termina; por isso `pg_stat_ssl` mostra `ssl=false` no servidor.
- [FATO] IP forjado não chega ao rate limit nem à auditoria. [HIPÓTESE] o motivo é a borda do Railway
  reescrever o `X-Forwarded-For`; isso não foi verificado no código do Railway. Ponto de atenção: o app usa
  `trustProxy: true`; se a hospedagem mudar, revisar.
- [FATO] As 4 contas de teste e o client `prod-smoke-temp` continuam no banco (contas `suspended`, client
  `disabled`). O apagamento, que incluía 47 linhas de `audit_logs` dos testes, foi bloqueado pelo modo
  automático por apagar auditoria. Fica para decisão do dono.
- [AUSENTE] Restauração de backup do Neon não testada; branch sem proteção (recurso pago).

## Validação final e hardening da produção (15/12/2026, 09:52–10:15 BRT)

Produção fixada em `994a2546d6bd…` durante toda a validação (deploy `7fe2e448`).

| Item                      | Resultado                                                                                                                             | Evidência                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Domínio                   | `hub.gamepro.gg` verified; CNAME propagado; TXT `_railway-verify.hub` presente                                                        | `domain-status`; Google DNS                                            |
| Certificado               | `CERTIFICATE_STATUS_TYPE_VALID`; navegador carrega `https://hub.gamepro.gg` sem aviso                                                 | Railway; navegador                                                     |
| HTTP → HTTPS              | `http://hub.gamepro.gg/health` termina em `https://hub.gamepro.gg/health`                                                             | navegador                                                              |
| `/health`, `/ready`       | `{"status":"ok"}`, `{"status":"ready"}` pelo domínio definitivo                                                                       | navegador                                                              |
| Discovery / JWKS          | `issuer` e todos os endpoints em `https://hub.gamepro.gg`; PKCE só `S256`; JWKS 1 chave, sem campos privados                          | navegador                                                              |
| CSP no domínio            | `fetch` dentro da página bloqueado (`default-src 'none'`), como esperado                                                              | navegador                                                              |
| `/` antes da correção     | **404 em JSON** (`Route GET:/ not found`)                                                                                             | navegador → corrigido neste PR                                         |
| RLS                       | ver `docs/security/rls-and-isolation.md`                                                                                              | SQL + testes                                                           |
| Isolamento entre usuários | 17/17                                                                                                                                 | `scripts/smoke-cross-user.ts`                                          |
| Contas/client de teste    | inertes 6/6; nada apagado                                                                                                             | `scripts/smoke-suspended.ts`; `docs/operations/test-data-retention.md` |
| Logs                      | URL sem query string; 0 ocorrências de `token=`, `password`, `Bearer `, `refresh_token`, `code_verifier`, `_session=` desde 12:00 UTC | RailQL                                                                 |
| Backup Neon               | sem agendamento (recurso pago); snapshot manual `snap-mute-cake-avvl1py7` criado (limite Free: 1)                                     | Neon API                                                               |
| Deploy automático         | produção fixada no commit; staging segue a `main`                                                                                     | `describe-service` dos dois serviços                                   |

**Correções deste PR:** homepage do GamePro ID (5 idiomas, VGL); `/login` e `/register`; páginas de erro HTML
para navegador e JSON enxuto para API, sem mensagem interna (antes, `ZodError` virava 500 com detalhe); logo
imagem + "HUB ID" nos e-mails e no cabeçalho; testes de RLS (com mutação) e de site/imagens.

[AUSENTE] Emissor e validade do certificado: o crt.sh recusou a consulta automatizada (robots) e depois
respondeu 404; a workspace não alcança `hub.gamepro.gg` para `openssl s_client`.

**Depois do merge do #16 (`31df0af`):** staging publicado (deploy `c0fb1f1d`) e produção **sem deploy novo**
(continua `7fe2e448`/`994a254`): `GET /` 200 no staging × 404 na produção. Staging: OIDC 14/14,
painel/MFA/link 24/24; `/login`, `/register` (303), imagens (200, `image/png`, CORP correto), 404 HTML e JSON.
A homepage e a logo dos e-mails **ainda não estão em produção**: dependem do deploy aprovado.
