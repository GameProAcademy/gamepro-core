# GamePro Core

Infraestrutura central de **identidade (GamePro ID)**, **direitos de acesso** e **pagamentos (GamePro Payments)**
do ecossistema GamePro — CS2 PRO, Academy, Community, Admin e apps futuros.

- **GamePro ID**: OpenID Provider (OIDC/OAuth com PKCE) em `login.gamepro.network`, baseado no
  `oidc-provider` (OpenID Certified). SSO entre todos os apps.
- **GamePro Payments** (Fase 4): Stripe Billing com checkout próprio (Payment Element), webhooks confiáveis
  e entitlements.

Estado e roadmap: [`docs/architecture/overview.md`](docs/architecture/overview.md) ·
Decisões: [`docs/adr`](docs/adr) · Pendências do dono: [`docs/operations/external-actions.md`](docs/operations/external-actions.md)

## Rodar localmente

```bash
pnpm install
cp .env.example .env           # preencha DATABASE_URL (Postgres local)
pnpm --filter @gamepro/core cli keys:generate   # cole a saída no .env
pnpm --filter @gamepro/core migrate
pnpm --filter @gamepro/core dev                  # http://localhost:3000/.well-known/openid-configuration
```

## Testar

`pnpm verify` executa format, lint, typecheck, testes, audit e build (o mesmo do CI). Os testes sobem um
PostgreSQL real em memória (PGlite) e exercitam o protocolo pela rede.

## Publicar

Railway (Railpack) usa `railway.json`: build, migrations no `preDeployCommand`, health check em `/ready`.

## Integrar um app

[`docs/integrations/README.md`](docs/integrations/README.md)
