# Runbook — banco de produção no Neon

> Estado em 15/12/2026 (UTC). Sem senhas nem connection strings neste arquivo.

## Recursos

| Item             | Valor                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Organização Neon | GamePro (`org-sparkling-term-00910016`), plano **Free**                                                                       |
| Projeto          | `gamepro-core-production` (`steep-sound-93144951`), criado pelo Claude em 15/12 12:14 UTC                                     |
| Região           | `aws-us-east-1` (N. Virginia), a mais próxima do Railway `us-east4`                                                           |
| Postgres         | 17.12 (mesma major do staging e do CI)                                                                                        |
| Branch           | `production` (`br-super-dream-avtq1yue`), padrão e primária. **Não protegida**: recurso pago                                  |
| Compute          | `ep-autumn-base-avxf7acm`, autoscaling 0,25–1 CU, scale-to-zero padrão (5 min)                                                |
| Database         | `gamepro_core`                                                                                                                |
| Retenção (PITR)  | 6 h (`history_retention_seconds=21600`, limite do Free)                                                                       |
| Outro projeto    | `GamePro` (`wild-math-57652604`, sa-east-1, Postgres 18), criado pelo dono no console; **não usado** pelo Core e não alterado |

## Roles

| Role         | Uso                           | Atributos (verificados em `pg_roles`)                                                                                              |
| ------------ | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `core_owner` | administração (dono do banco) | criada pelo Neon; membro de `neon_superuser`, `createdb`, `createrole`, `bypassrls`. **Nunca** usada pelo app                      |
| `core_app`   | runtime **e** migrations      | `login`, sem superuser/createdb/createrole/replication/bypassrls, `noinherit`, `connection limit 20`, sem pertencer a nenhuma role |

Grants: `revoke all on database gamepro_core from public`; `core_app` tem `connect, temporary` no banco e
`usage, create` em `public`; `create` em `public` revogado de `public`. As 11 tabelas pertencem a `core_app`,
têm RLS ligada, 0 policies e nenhum grant para outra role.

**Decisão: sem role separada de migrations.** Com RLS ligada e sem policies, uma role de runtime que não fosse
dona das tabelas seria bloqueada pelo próprio RLS; a alternativa seria policy por role (permissiva) ou
`bypassrls`, ambas piores. O modelo é o mesmo do staging (testado), e a administração fica separada
(`core_owner`, fora do app). Se um dia houver role de migrations, ela entra com policies explícitas por role,
em PR próprio.

A senha de `core_app` foi gerada localmente (32 bytes aleatórios). O Neon não aceita verifier SCRAM pronto,
então ela foi enviada uma vez no `create role` e gravada só nas variáveis do Railway.

## Conexões

| Variável                | Host                                | Uso                                        |
| ----------------------- | ----------------------------------- | ------------------------------------------ |
| `DATABASE_URL`          | `ep-autumn-base-avxf7acm-pooler…`   | tráfego do app (PgBouncer, modo transação) |
| `DATABASE_URL_UNPOOLED` | `ep-autumn-base-avxf7acm…` (direto) | só migrations (`migrate-cli`, PR #14)      |

Sem `sslmode` na URL (o app recusa); TLS por `DATABASE_SSL=true` + `DATABASE_SSL_CA=system`, com
`rejectUnauthorized: true` (verificação de certificado e hostname, equivalente a `verify-full`).

**TLS:** o Neon exige TLS em toda conexão, e o proxy dele termina o TLS. Por isso `pg_stat_ssl` e `SHOW ssl`
mostram `off` do lado do servidor, o que é esperado (documentação do Neon, "Connect to Neon securely").

**Compatibilidade com o pooler:** o código não usa LISTEN/NOTIFY, advisory locks, prepared statements
nomeados nem `SET` de sessão; as transações usam um client único (`apps/core/src/db/pg.ts`).

**Compatibilidade Supabase → Neon:** as migrations não usam `auth.uid()`, `auth.users`, PostgREST nem
extensões (só `plpgsql`); a 0002 só revoga `anon`/`authenticated` se existirem. Data API do Neon e Neon Auth
**não** foram ativados: o GamePro ID é o IdP.

## Plano Free: limites e riscos (docs do Neon, 15/12/2026)

- 100 CU-horas por projeto/mês. A 0,25 CU, isso dá ~400 h de compute **ativo**/mês. O scale-to-zero (5 min sem
  conexão) mantém a conta dentro do limite; tráfego contínuo 24 h não cabe.
- Estourar a cota **suspende o compute** até o reset mensal: o Core fica fora do ar (SQLSTATE 53000/HTTP 402).
- 1 GB de storage por projeto; 5 GB de transferência pública por mês.
- Cold start medido: primeira requisição depois da suspensão em ~1 s (`/ready`); o pool se reconectou sem erro.
- PITR de só 6 h; sem branch protegida; sem SLA. **Não é produção crítica de alta disponibilidade.**
- Snapshot manual (o Free permite 1, sem agendamento): `snap-mute-cake-avvl1py7`
  (`baseline-2026-12-15-pos-auditoria`, 13:08 UTC). Restauração **não testada**.
- Antes de usuários reais: decidir plano pago ou aceitar os riscos por escrito, e testar uma restauração.

## Operação

- Ver consumo: console do Neon → projeto → Usage (a API de consumo exige plano pago).
- Rotacionar a senha de `core_app`: gerar uma nova, `alter role core_app password '…'` como `core_owner`,
  atualizar `DATABASE_URL` e `DATABASE_URL_UNPOOLED` no Railway (produção) e redeployar.
