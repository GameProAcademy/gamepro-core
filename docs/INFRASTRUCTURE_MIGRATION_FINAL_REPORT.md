# Migração da infraestrutura GamePro — relatório (estado em 16/12/2026, 01:30 UTC)

> **Status: EM ANDAMENTO — a missão NÃO está concluída.** Etapas obrigatórias ainda não executadas
> estão marcadas como `BLOCKED` ou `NOT TESTED` na matriz (§4), com o motivo e a decisão pendente
> (§5). Nenhum dado de origem foi apagado além das demos `.dem` de teste autorizadas pelo dono.

Base: auditoria de 15/12/2026 (doc "GamePro — Auditoria de Arquitetura de Bancos"), opção **F**
(híbrida, um banco por domínio). Nenhum segredo aparece neste documento.

## 1. Arquitetura-alvo e estado de cada domínio

| Domínio                   | Destino                                                           | Estado                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core + Pay (produção)     | Neon `gamepro-core-production` (`steep-sound-93144951`)           | Em uso. Migrations 0001–0004 aplicadas; 0005 (billing) e 0006 (papéis owner/runtime) ainda não liberadas em produção. Schemas `core`/`pay`: não criados (fase 6) |
| Core + Pay (staging)      | Neon `gamepro-core-staging` (`dawn-tooth-48165279`), PG 17        | **Pronto**: 0001–0006, hash de schema conferido, `core_owner` dono, `core_app` runtime; Railway staging apontado; smoke OIDC 14/14                               |
| Core antigo               | Supabase `gamepro-core` (`cmnzbrvyxocsesmklwgw`)                  | **Pausado, não excluído** (dados de billing E2E copiados para o Neon staging)                                                                                    |
| Academy                   | Supabase `gamepro-academy` (`yojkjzrcjmhrzqsfpkwp`)               | Mantido como está. Backup: **BLOCKED** (§5.1)                                                                                                                    |
| CS2 PRO                   | Supabase `cs2pro` (`wnrqnkvuclvtfdkuuabs`, us-east-1, PG 17.12)   | Projeto criado e vazio. Migração de dados/Auth/cron/filas: **não executada** (§5)                                                                                |
| CS2 PRO (origem)          | Lovable Cloud                                                     | Em produção, intacto (exceto exclusão das demos de teste). Fonte de rollback                                                                                     |
| Community                 | —                                                                 | Só o padrão documentado (um projeto Supabase Free por domínio, mesma receita de backup)                                                                          |
| Neon `wild-math-57652604` | —                                                                 | Mantido, não excluído (decisão registrada na auditoria)                                                                                                          |
| Objetos                   | Cloudflare R2 `gamepro-backups`, `cs2pro-raw-evidence` (privados) | Criados; acesso só pelo Worker `gamepro-r2-gateway`                                                                                                              |

## 2. O que foi feito, com evidência

### 2.1 Core staging no Neon e merge do PR #24

- Neon `dawn-tooth-48165279` (branch `br-dark-sky-avrwto6v`, endpoint `ep-patient-waterfall-avlr30lm`), banco `gamepro_core`.
- Migrations 0001–0006 aplicadas como o `migrate.ts`; hash de schema igual ao de referência (`e0d37213…` para 0001–0004); 28 tabelas com a policy `core_app_runtime`.
- PR #24 (0006 `core_app_runtime`, ADR-0010) mesclado em `5c2c308`, depois de sincronizar com o trabalho da outra sessão (#21 billing como 0005, #23); `pnpm verify` 124/124 e CI verde; nada da outra sessão sobrescrito.
- Railway staging (`core`) com `DATABASE_URL` = `core_app` (pooler) e `DATABASE_URL_UNPOOLED` = `core_owner`; smoke OIDC 14/14 antes e depois do deploy `0603a23e`.
- Supabase `gamepro-core` pausado (não excluído).

### 2.2 pg_restore/pg_dump 18.7 compilados da fonte oficial

Tag `REL_18_7` (commit `f5c41f6681c910b3f69951bf6fb97c6d74605d25`) do repositório oficial do PostgreSQL. SHA-256: `pg_restore` `3d60270b…a2585d`, `pg_dump` `7b5554c6…50456b`.

### 2.3 Divergência do backup do Lovable — resolvida

A "divergência" (13/29/274/14 contra 10/26/271/11) era **erro do meu contador**: ele contava o terminador `\.` e linhas vazias do `COPY` (+3 por tabela). Com o contador corrigido, 185 de 188 tabelas batem exatamente. As 3 diferenças estão explicadas:

- `cron.job_run_details` cresceu;
- `storage.objects` tem +1, que é o próprio arquivo de export (bucket `database_export_15_12_26`, 24.241.587 bytes, criado às 14:29:40 UTC);
- `pgmq.meta` é gerido pela extensão.

Origem do arquivo: banco de **produção** do Lovable, 15/12/2026 14:29 UTC. Restauração local completa: 0 erros, 173/173 tabelas com contagem igual, objetos iguais aos da produção (144 tabelas, 318 funções, 83 triggers, 412 índices, 243 FKs, 236 policies, 23 enums). **Um backup definitivo novo será gerado no momento do corte** (§5.3).

### 2.4 Retenção de demos: 6 h após o processamento, protocolo existente reativado

Ver `cs2-pro-hub/docs/infrastructure/DEMO_RETENTION_V2.md`.

- PR #649 (`52f3f9a1`) com a migration `20261215190000`, aplicada em produção com registro.
- O mecanismo G.6 existente foi religado; nenhum mecanismo paralelo foi criado.
- O prazo conta a partir de `finished_at` (UTC). Jobs ainda em processamento não são apagados. Um retry não reinicia o prazo (`DEMO_EXPIRED`).
- A concorrência continua com claim por token (`SKIP LOCKED`).
- Integridade incompleta não segura a demo para sempre: o limite explícito é de 72 h (`ELIGIBLE_INCOMPLETE_HARD_LIMIT`).
- 17 cenários comportamentais passaram numa cópia restaurada da produção.

Demos de teste antigas:

- 56 apagadas com ausência confirmada, mais 11 `already_absent`, 0 falhas;
- o bucket `demos` foi de 57 para 1 objeto (o último sai em 17/12 21:42 UTC, pelo mesmo cron);
- dados analíticos inalterados.

### 2.5 R2 e gateway

- Buckets privados (`r2.dev` desligado).
- Lifecycle `expire-db-backups-30d` (prefixo `db/`, 30 dias; multipart abortado em 1 dia).
- Worker `gamepro-r2-gateway`:
  - guarda apenas o SHA-256 dos tokens;
  - recusa `.dem` e o magic `PBDEMS2`;
  - exige SHA-256 (verificado pelo R2 no `put`);
  - PUT é idempotente (409 se o conteúdo for diferente);
  - não tem DELETE.

### 2.6 Backups diários criptografados com teste real de restauração

Código em `ops/db-backup` (PRs #29, #31). Serviço cron no Railway, projeto **GamePro Ops**, serviço `db-backup`, às 06:17 UTC.

Fluxo:

1. `pg_dump --snapshot`, com a contagem exata de cada tabela feita no mesmo snapshot.
2. Criptografia `age`.
3. Upload em partes pelo gateway.
4. Manifesto.
5. Teste de restauração: baixa do R2, confere os SHA-256, descriptografa, restaura num PG 17 descartável e exige contagens idênticas.

Papel `gp_backup_ro` (`pg_read_all_data`, `BYPASSRLS`, `default_transaction_read_only=on`) em Core prod e staging.

Primeira execução real (15/12 19:20 UTC), tudo `PASS`:

- `core_prod`: 11 tabelas / 193 linhas;
- `core_staging`: 33 tabelas / 86 linhas.

Os testes negativos (corrupção, adulteração, chave errada, escrita concorrente, multipart) estão no README do runner.

## 3. Custos

Nenhum plano pago foi contratado.

- **Railway Hobby:** uso do período foi $2,89 de $5 incluídos (fatura continua $5,00). O cron diário de backup cabe no uso incluído.
- **R2:** backups criptografados na ordem de centenas de KB por dia (Core) e cerca de 19 MB por dia esperados para o CS2 PRO; abaixo dos 10 GB gratuitos com retenção de 30 dias.
- **Neon e Supabase:** planos free.

## 4. Matriz de testes

| #   | Item                                                              | Status     | Evidência / motivo                                                                                                                   |
| --- | ----------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | Core staging no Neon (schema, papéis, policies)                   | PASS       | hash de schema; 28 policies; smoke OIDC 14/14                                                                                        |
| T2  | Merge #24 sem perder trabalho da outra sessão                     | PASS       | `5c2c308`; 0005 da outra sessão preservada                                                                                           |
| T3  | Supabase Core antigo pausado (não excluído)                       | PASS       | status INACTIVE                                                                                                                      |
| T4  | Binário pg 18.7 de fonte oficial                                  | PASS       | tag/commit e SHA-256 acima                                                                                                           |
| T5  | Divergência do backup explicada                                   | PASS       | §2.3                                                                                                                                 |
| T6  | Restauração completa do export do Lovable                         | PASS       | 173/173 tabelas iguais (local)                                                                                                       |
| T7  | Retenção 6 h — lógica (17 cenários)                               | PASS       | DEMO_RETENTION_V2.md                                                                                                                 |
| T8  | Retenção 6 h — produção ativa                                     | PASS       | migration registrada; cron apagando                                                                                                  |
| T9  | Exclusão das demos de teste                                       | PARTIAL    | 56+11 feitas; 1 agendada (17/12); `.dem` de `r5-forensic-staging` §5.4                                                               |
| T10 | Dados analíticos preservados                                      | PASS       | contagens antes = depois                                                                                                             |
| T11 | R2 privado + lifecycle 30 dias                                    | PASS       | configuração do bucket                                                                                                               |
| T12 | Gateway — bucket de backups                                       | PASS       | PUT/GET/LIST + SHA-256 na execução real                                                                                              |
| T13 | Gateway — bucket de evidências RAW                                | PASS       | 4.866/4.866 objetos, 628.352.474 bytes = origem, conferido pela API do R2 (cs2-pro-hub `docs/infrastructure/CS2PRO_MIGRATION.md` M6) |
| T14 | Backup + restore real — Core prod e staging                       | PASS       | execução de 15/12 19:20 UTC                                                                                                          |
| T15 | Backup + restore real — Academy                                   | PASS       | 15/12 20:33 UTC: 71 tabelas / 2.254 linhas idênticas (papel `gp_backup_ro` aprovado pelo dono)                                       |
| T16 | Backup + restore real — cs2pro                                    | NOT TESTED | banco recebeu o ensaio; entra no backup diário a partir do corte                                                                     |
| T17 | Migração CS2 PRO → `cs2pro` (DB, Auth, funções, RLS, cron, filas) | PARTIAL    | ensaio completo no destino real (M1–M4: 148 tabelas / 130.987 linhas idênticas, 10/10 usuários, 65 FKs, fila); cron só no corte      |
| T18 | Isolamento entre duas contas no `cs2pro`                          | PASS       | M5: cada conta vê só o seu (A 1/4/4, B 1/42/40), 0 da outra; mesmo comportamento sem sessão que a produção                           |
| T19 | Login, cadastro, recuperação, MFA, sessões no destino             | NOT TESTED | depende de T17/T20                                                                                                                   |
| T20 | Corte (hospedagem Cloudflare + DNS)                               | BLOCKED    | §5.2                                                                                                                                 |
| T21 | Upload/processamento/parser após o corte                          | BLOCKED    | §5.2 (armazenamento temporário de demos)                                                                                             |
| T22 | Core produção: schemas `core`/`pay`, papéis `pay_*`               | NOT TESTED | fase 6 não iniciada; produção ainda em 0004                                                                                          |
| T23 | Monitoramento 14 dias                                             | NOT TESTED | começa no corte                                                                                                                      |
| T24 | Remoção da dependência do Lovable                                 | NOT TESTED | só após T23                                                                                                                          |
| T25 | MFA no Core staging novo                                          | PARTIAL    | 6/6 checks antes da etapa de e-mail real                                                                                             |

## 5. Bloqueios e decisões pendentes do dono

1. **Papel de backup/migração nos bancos Supabase.** Criar um login `BYPASSRLS` com leitura total no Supabase da Academy (e o equivalente no `cs2pro`) foi barrado pela proteção automática da sessão. Precisa de aprovação explícita. Sem isso não há backup da Academy, e a migração para o `cs2pro` fica sem credencial de escrita para o restore.
2. **Demos novas após o corte.** O Supabase Free limita arquivos a 50 MB (as demos têm em média ~327 MB). R2, Railway Bucket e alternativas foram proibidos. Sem um armazenamento temporário autorizado, o upload de demos para de funcionar no corte. É preciso escolher: autorizar o R2 **só para `.dem` temporária** sob a retenção de 6 h, manter as demos no Lovable até outra solução, ou um plano pago do Supabase.
3. **Hospedagem e DNS.** O app TanStack Start precisa ser portado para Cloudflare Workers. O DNS de `gamepro.network` não está na conta Cloudflare do dono e precisa ser apontado por ele. Um backup definitivo novo será gerado e validado no momento do corte, não antes.
4. **`.dem` em `r5-forensic-staging`** (452 MB, sem job). O protocolo não o alcança; sai com o desligamento do Lovable Cloud ou por exclusão manual no painel.

## 6. Rollback

- O Lovable Cloud segue intacto e em produção.
- O Supabase Core antigo está pausado e pode ser reativado.
- A retenção v1 pode voltar por migration, com a mesma mecânica de registro.
- Os backups ficam 30 dias no R2.
