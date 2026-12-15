# ADR-0010 — Dono das tabelas separado da role de runtime

- Status: aceito (2026-12-15) — Missão Mestre "Migração definitiva da infraestrutura GamePro", §2.1:
  "Nenhuma role de runtime deverá ser proprietária das tabelas."

## Contexto

Até aqui `core_app` era dona das 11 tabelas (`docs/security/rls-and-isolation.md`, `docs/runbooks/deploy.md`).
O dono ignora RLS sem `FORCE`, então o modelo funcionava sem policies, mas o processo da aplicação em produção
podia executar `DROP`, `ALTER` e `TRUNCATE` nas próprias tabelas: uma injeção de SQL ou uma credencial vazada
teria poder de DDL.

## Decisão

- **`core_owner`** é dona das tabelas e só é usada pelas migrations (pre-deploy) e por operações
  administrativas. No Railway ela entra como `DATABASE_URL_UNPOOLED` (conexão direta), que `migrate-cli` já
  prefere (`apps/core/src/db/pg.ts`, `migrationDatabaseUrl`).
- **`core_app`** é a role de runtime (`DATABASE_URL`, pooler): só `SELECT/INSERT/UPDATE/DELETE` nas tabelas e
  `USAGE` nas sequências; sem `TRUNCATE`, sem `CREATE` no schema, sem ownership, sem `BYPASSRLS`.
- Como `core_app` deixa de ser dona, o RLS passa a valer para ela. A migration `0006_runtime_role_policies.sql`
  cria em cada tabela de `public` a policy `core_app_runtime` (`for all to core_app using (true) with check
(true)`). Nenhuma outra role recebe policy: `anon`, `authenticated` e qualquer role criada por engano continuam
  vendo 0 linhas (e sem grant nem leem).
- Toda tabela nova deve receber a mesma policy na própria migration. O teste
  `apps/core/test/database.test.ts` falha se alguma tabela de `public` ficar sem `core_app_runtime`.
- O isolamento **entre usuários** continua sendo feito pela aplicação (consultas parametrizadas, usuário tirado
  da sessão OIDC). A policy não o substitui; ela só delimita qual role do banco pode operar.

## Consequências

- Os grants de DML para `core_app` precisam existir em cada ambiente. No Neon, a role criada com acesso
  `read_write` recebe default privileges sobre as tabelas do dono, agora e no futuro.
- Staging (Neon `gamepro-core-staging`, `dawn-tooth-48165279`) nasce já nesse modelo. A produção
  (`steep-sound-93144951`) passa a ele com a transferência de ownership descrita em
  `docs/runbooks/neon-production.md`, feita com backup e janela de rollback.
- Rollback: `alter table … owner to core_app` devolve o modelo anterior; a policy é inofensiva para o dono.
