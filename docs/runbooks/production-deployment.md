# Runbook — deploy de produção

Pré-requisitos (ver `operations/external-actions.md`): ambiente `production` criado no painel do Railway
(vazio, sem duplicar o staging) e banco de produção decidido e provisionado.

## 1. Banco (Supabase de produção)

1. Projeto Supabase exclusivo, região `us-east-1` (perto do Railway us-east4).
2. Criar a role da aplicação, como no staging (`docs/audits/2026-12-15-staging-audit.md`): `core_app` com
   `login`, sem `superuser`/`bypassrls`, `connection limit 20`, senha por verifier SCRAM gerado localmente.
3. `DATABASE_URL` no formato do pooler de sessão do Supabase, **sem** `sslmode` na URL (o app recusa);
   TLS por `DATABASE_SSL=true` + `DATABASE_SSL_CA=supabase` (CA versionada em `apps/core/certs/`).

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

## 3. Configuração do serviço (igual ao staging, conferida em 15/12)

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

`STAGING_URL=<url> npx tsx apps/core/scripts/smoke-staging.ts` (OIDC, 14 checks) e
`smoke-staging-mfa.ts` (painel, MFA, link) usam um client de smoke com redirect localhost, que **não existe
em produção**. Em produção, os testes seguros são os do relatório (`/health`, `/ready`, discovery, JWKS,
headers, TLS) mais um client de teste com redirect https próprio, removido ao final.
