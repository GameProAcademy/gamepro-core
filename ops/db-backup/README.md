# db-backup — backups criptografados dos bancos GamePro no Cloudflare R2

Serviço cron no Railway (projeto **GamePro Ops**, serviço `db-backup`), diário às **06:17 UTC**
(03:17 BRT). Cada execução faz o backup de todos os alvos e, em seguida, um **teste real de
restauração** do backup que acabou de ser lido de volta do R2. Nenhum outro serviço usa este código.

## Fluxo por alvo

1. Sessão `REPEATABLE READ READ ONLY` + `pg_export_snapshot()`.
2. Contagem exata de linhas de todas as tabelas dos schemas do alvo **no snapshot** (`\gexec`,
   um `count(*)` por tabela — sem libxml, sem criar funções no banco).
3. `pg_dump --format=custom --snapshot=<id>`: dump e contagens enxergam os mesmos dados.
4. Criptografia `age` (X25519). Este serviço tem a chave **pública** para cifrar e a identidade
   privada só para o teste de restauração; nenhuma URL de banco entra no arquivo.
5. Upload via `gamepro-r2-gateway` em partes de até 90 MB (o gateway recusa > 95 MB, recusa `.dem`
   e magic `PBDEMS2`, e o R2 confere o SHA-256 de cada parte no `put`). PUT é idempotente: a mesma
   chave com outro conteúdo é recusada (409). Não existe DELETE no gateway.
6. Manifesto `db/<alvo>/<AAAA-MM-DD>/<ts>.manifest.json` (por último): versão do servidor, schemas,
   id do snapshot, SHA-256 de cada parte e do arquivo inteiro, contagem por tabela.

Teste de restauração: lista `db/<alvo>/`, pega o manifesto mais recente, baixa as partes, confere
cada SHA-256 e o do arquivo inteiro, descriptografa, restaura num PostgreSQL 17 descartável dentro
do container e exige contagem **idêntica** à do manifesto em todas as tabelas. Qualquer diferença
encerra a execução com código ≠ 0 (o Railway marca o cron como falho).

## Retenção

Regra de lifecycle `expire-db-backups-30d` no bucket privado `gamepro-backups`, prefixo `db/`:
objetos expiram 30 dias após a criação; multipart incompleto é abortado após 1 dia. O bucket não
tem acesso público (`r2.dev` desligado); o acesso é só pelo gateway com token (o Worker guarda
apenas o SHA-256 dos tokens).

## Variáveis do serviço (Railway; nunca em código)

| Variável                  | Conteúdo                                                                 |
| ------------------------- | ------------------------------------------------------------------------ |
| `BACKUP_TARGETS`          | alvos separados por espaço, ex.: `core_prod core_staging cs2pro academy` |
| `BACKUP_URL_<ALVO>`       | URL do papel **somente leitura** `gp_backup_ro` (`pg_read_all_data`)     |
| `BACKUP_SCHEMAS_<ALVO>`   | schemas do dump, separados por vírgula (padrão `public`)                 |
| `RESTORE_PRESQL_<ALVO>`   | SQL opcional antes do restore (roles/extensões stub do Supabase)         |
| `R2GW_URL` / `R2GW_TOKEN` | gateway e token do bucket `gamepro-backups`                              |
| `AGE_RECIPIENT`           | chave pública age                                                        |
| `AGE_IDENTITY`            | identidade age (só para o teste de restauração)                          |
| `MODE`                    | `both` (padrão), `backup` ou `restore-test`                              |

O papel `gp_backup_ro` tem `default_transaction_read_only = on`: o backup não consegue escrever.

## Restauração manual (incidente)

```sh
# 1. baixar o manifesto e as partes do dia desejado pelo gateway (GET /v1/backups/<chave>)
# 2. conferir: sha256sum de cada parte == manifest.parts[].sha256
cat <ts>.dump.age.part* > db.dump.age   # sha256sum == manifest.encrypted_sha256
age -d -i identidade.txt -o db.dump db.dump.age
# 3. restaurar num banco NOVO (nunca por cima do de produção) e conferir as contagens do manifesto
pg_restore --no-owner --no-acl --exit-on-error -d "<url do banco novo>" db.dump
```

Para o Supabase, criar antes no banco novo os roles `anon`, `authenticated`, `service_role` etc. (o
`RESTORE_PRESQL_<ALVO>` do serviço é o modelo). A identidade age fica nas variáveis do serviço e com
o dono, fora do repositório.

## Testes executados antes do deploy (cópia restaurada da produção do CS2 PRO, PG 18.7 local)

| Caso                                                  | Resultado                                      |
| ----------------------------------------------------- | ---------------------------------------------- |
| backup + restore completo (173 tabelas, 130.842 rows) | PASS, contagens idênticas                      |
| 3.000 inserts concorrentes durante o backup           | PASS: snapshot viu 1.288, restore viu 1.288    |
| upload em 4 partes (`BACKUP_PART_BYTES=5000000`)      | PASS                                           |
| parte corrompida no armazenamento                     | detectado: `part_sha_mismatch`, saída ≠ 0      |
| manifesto adulterado (+1 linha numa tabela)           | detectado: `restore_count_mismatch`, saída ≠ 0 |
| identidade age errada                                 | detectado: `decrypt_failed`, saída ≠ 0         |
