# Runbook — deploy do GamePro Core no Railway

## Configuração efetiva (fonte da verdade: configurações do serviço no Railway)

O `railway.json` do repositório **não é aplicado** a serviços criados pela API do Railway (config-as-code é
legado para serviços novos). Verificado em 2026-12-15: o 1º deploy (`0e87721d`) subiu sem pre-deploy nem
health check, e `schema_migrations` não existia. A configuração abaixo foi gravada no serviço `core`
(ambiente `staging`); o `railway.json` fica como referência.

| Campo                   | Valor                                                                 |
| ----------------------- | --------------------------------------------------------------------- |
| Build                   | `pnpm install --frozen-lockfile && pnpm --filter @gamepro/core build` |
| Pre-deploy (migrations) | `node apps/core/dist/db/migrate-cli.js`                               |
| Start                   | `node apps/core/dist/server.js`                                       |
| Health check            | `/ready` (60 s)                                                       |
| Restart                 | ON_FAILURE, 5 tentativas                                              |
| Região / saída          | us-east4, IPv6 ligado (host direto do Supabase é IPv6)                |

## Variáveis (staging)

Não secretas: `NODE_ENV=production`, `PORT=8080`, `ISSUER`, `DATABASE_SSL=true`, `DATABASE_SSL_CA=supabase`.
Secretas (só no Railway): `DATABASE_URL` (papel `core_app`, pooler, **sem** `sslmode`),
`DATABASE_URL_UNPOOLED` (papel `core_owner`, conexão direta, usada só pelo pre-deploy de migrations; ADR-0010),
`OIDC_JWKS`, `COOKIE_KEYS`, `CLIENT_SECRET_ENCRYPTION_KEY`. Gerar novas com `pnpm --filter @gamepro/core cli keys:generate`.
Produção terá valores próprios — nunca reutilizar os do staging.

## Validar um deploy

1. `GET /health` e `GET /ready` → 200 (`/ready` exige banco acessível **e** todas as migrations do build aplicadas; senão 503 `migrations_pending`).
2. `select version from schema_migrations` no Supabase do Core.
3. `STAGING_URL=<url> pnpm --filter @gamepro/core exec tsx scripts/smoke-staging.ts` → todos PASS
   (exige o client `staging-smoke`, redirect `http://localhost:5173/callback`, que nunca é chamado).
4. Fluxos de conta: `STAGE=register|verify|forgot|reset tsx scripts/smoke-staging-account.ts`; os links
   (`VERIFY_TOKEN`, `RESET_TOKEN`) vêm do `email_outbox` (`set local role core_app`).

## Operar o banco como administrador

As tabelas pertencem a `core_app`. O papel `postgres` do Supabase recebeu `grant core_app to postgres with set
true, inherit false`: para escrever, use `begin; set local role core_app; ...; commit;`.

## Rollback

Railway → serviço `core` → deployment anterior → Rollback. Migrations são só aditivas; não há down-migration.
