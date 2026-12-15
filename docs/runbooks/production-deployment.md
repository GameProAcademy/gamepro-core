# Runbook — deploy de produção

Estado em 15/12/2026: **implantado** no ambiente `production` (serviço `core-production`), banco Neon
(`runbooks/neon-production.md`). Primeiro deploy `aa22a099` (commit `7bcac74`), SUCCESS.

## 1. Banco

Neon `gamepro-core-production`, branch `production`, database `gamepro_core`, role `core_app`. Detalhes,
roles, TLS e limites do plano em `runbooks/neon-production.md`.

## 2. Variáveis do serviço `core` no ambiente `production`

| Variável                       | Obrigatória | Valor em produção                                                           | Origem                |
| ------------------------------ | ----------- | --------------------------------------------------------------------------- | --------------------- |
| `NODE_ENV`                     | sim         | `production`                                                                | fixo                  |
| `PORT`                         | sim         | `8080` (porta do domínio Railway)                                           | fixo                  |
| `ISSUER`                       | sim         | temporário `https://<prod>.up.railway.app`; depois `https://hub.gamepro.gg` | Railway / DNS         |
| `DATABASE_URL`                 | sim         | Supabase **de produção**, role `core_app`                                   | Supabase produção     |
| `DATABASE_SSL`                 | sim         | `true`                                                                      | fixo                  |
| `DATABASE_SSL_CA`              | sim         | `supabase`                                                                  | CA pública versionada |
| `COOKIE_KEYS`                  | sim         | nova, ≥ 32 caracteres cada                                                  | `keys:generate`       |
| `OIDC_JWKS`                    | sim         | novo par de chaves                                                          | `keys:generate`       |
| `CLIENT_SECRET_ENCRYPTION_KEY` | sim         | nova, 32 bytes base64                                                       | `keys:generate`       |
| `MAIL_TRANSPORT`               | não         | `outbox` (padrão) até o provedor estar pronto                               | decisão do dono       |
| `SMTP_URL`, `MAIL_FROM`        | só com smtp | **pendente** (Brevo + domínio remetente)                                    | conta do dono         |
| `ALLOW_LOOPBACK_REDIRECTS`     | não         | **não definir** (padrão `false`)                                            | —                     |
| `STRIPE_*`                     | futuro      | **pendente** (Fase de pagamentos)                                           | conta Stripe do dono  |

Nunca copiar valores do staging. Nunca imprimir valores.

## 3. Configuração do serviço `core-production` (aplicada em 15/12)

| Item              | Valor                                                                        |
| ----------------- | ---------------------------------------------------------------------------- |
| Fonte             | `GameProAcademy/gamepro-core`, branch `main`                                 |
| Builder           | Railpack                                                                     |
| Build             | `pnpm install --frozen-lockfile && pnpm --filter @gamepro/core build`        |
| Pre-deploy        | `node apps/core/dist/db/migrate-cli.js` (aplica migrations antes do tráfego) |
| Start             | `node apps/core/dist/server.js`                                              |
| Healthcheck       | `/ready`, 60 s (503 se banco fora ou migration do build ausente)             |
| Restart           | `ON_FAILURE`, 5 tentativas                                                   |
| Região / réplicas | us-east4, 1                                                                  |
| Limite de memória | 0,5 GB (controle de custo; uso observado no staging: 0,02–0,26 GB)           |
| Egress IPv6       | ligado (Supabase direto é IPv6)                                              |
| Desligamento      | SIGTERM → `app.close()` + `db.close()` (`apps/core/src/server.ts`)           |

## 4. Migrations

- Só aditivas (regra do projeto; migrations nunca destrutivas). Mudança incompatível segue
  expandir → migrar → contrair em PRs separados, com o código das duas versões convivendo.
- O pre-deploy falhando aborta o deploy; a versão anterior continua no ar.

## 5. Verificação depois de cada deploy

Os smokes aceitam `SMOKE_CLIENT_ID`, `SMOKE_REDIRECT` (https) e `SMOKE_ISSUER`. Em produção: criar um
client público de teste com redirect `https://example.com/...`, rodar `smoke-staging.ts` (14 checks) e
`smoke-staging-mfa.ts` (24 checks, códigos lidos do `email_outbox` pelo operador) e **desativar** o client
ao final (`status='disabled'`). Contas de teste ficam `suspended`.
