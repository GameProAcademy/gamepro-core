# ADR-0001 — Monólito modular em TypeScript, repositório e infraestrutura próprios

- Status: aceito (2026-12-15)

## Contexto

O Core precisa servir CS2 PRO, Academy, Community, Admin e apps futuros, com orçamento próximo de zero
(Railway Hobby, Supabase free/pro, Cloudflare). A organização já tem um padrão moderno em
`GameProAcademy/gamepro-academy`: pnpm workspaces, Node 22, Fastify 5, zod, jose, Vitest, tsup,
ESLint `strict`, Prettier, Railpack, CI com `format:check → lint → typecheck → test → audit → build` e gitleaks.

## Decisão

- Repositório independente `GameProAcademy/gamepro-core`, sem dependência de banco, secrets ou deploy do
  CS2 PRO (Lovable Cloud) e da Academy.
- **Um único serviço** (`apps/core`) com módulos separados por domínio: `identity`, `oidc`, `interaction`,
  e (fases seguintes) `entitlements`, `payments`, `notifications`, `admin`. Um worker separado só quando a
  carga ou o isolamento de falhas justificar (fila de webhooks/e-mails pode começar no mesmo processo).
- Mesmas convenções de código e de CI da Academy (não criar padrão paralelo).
- `packages/sdk` (`@gamepro/id-sdk`) para os apps consumidores.

## Consequências

- Custo mínimo (um serviço Railway). Fronteiras de módulo internas permitem extrair serviços depois.
- Banco único do Core com domínios em tabelas próprias; nenhum app consumidor acessa esse banco.
