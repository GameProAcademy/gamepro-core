# Retenção temporária de dados de teste em produção

> Decisão do dono (15/12/2026): **não apagar** as contas, os clients e a auditoria dos testes; manter tudo
> desativado como evidência. O Claude não apaga esses dados sem nova autorização.

| Item                                | Quantidade                    | Estado              | Origem                                                                      |
| ----------------------------------- | ----------------------------- | ------------------- | --------------------------------------------------------------------------- |
| Contas `smoke-*`, `mfa-*`, `link-*` | 4                             | `suspended`         | primeira validação (12:22–12:24 UTC)                                        |
| Contas `xuser-*`                    | 4                             | `suspended`         | isolamento entre usuários (2 de uma rodada interrompida por erro do script) |
| Conta `susp-c-*`                    | 1                             | `suspended`         | teste de suspensão                                                          |
| Client `prod-smoke-temp`            | 1                             | `disabled`          | primeira validação                                                          |
| Client `prod-xuser-temp`            | 1                             | `disabled`          | isolamento + suspensão                                                      |
| `audit_logs`                        | 57 (47 da primeira validação) | intactos            | todos os testes                                                             |
| `email_outbox`                      | 16                            | `held` (0 enviados) | todos os testes; destinatários `@example.com`                               |

Todos os e-mails usam `example.com`, domínio reservado (RFC 2606): ninguém recebe nada.

## Prova de que estão inertes (produção, 15/12/2026)

`apps/core/scripts/smoke-suspended.ts`, **6/6 PASS**: com a conta C ativa e tokens válidos em mãos, depois de
suspender C e desativar o client:

- o access token emitido antes → `userinfo` 401; o refresh token emitido antes → 401;
- a sessão SSO já aberta não abre o painel (303 para o login);
- o client desativado não inicia autorização (400);
- a senha **correta** da conta suspensa não autentica, nem por outro client ativo (`gamepro-account`) → 401.

Restam 10 refresh tokens não expirados no banco (hash SHA-256) e 10 sessões: todos de contas suspensas ou
clients desativados, portanto inutilizáveis (`findAccount` só aceita `active`; o adapter só carrega clients
`active`). Não há caminho público ao banco: Data API do Neon desligada, RLS em tudo, sem grants.

## Fim da retenção

Quando o dono autorizar: apagar as contas (cascata nas tabelas dependentes), os payloads OIDC delas, as
mensagens do outbox e os clients de teste. As linhas de `audit_logs` exigem decisão explícita, porque apagar
auditoria foi bloqueado pelo modo automático e é uma escolha de governança.
