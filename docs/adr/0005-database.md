# ADR-0005 — PostgreSQL próprio do Core (Supabase), acessado só pelo backend

- Status: aceito (2026-12-15); criação do projeto Supabase pendente (ver operations/external-actions.md)

- PostgreSQL 17 em um projeto Supabase **exclusivo do Core** (nunca o banco Lovable do CS2 PRO nem o da Academy).
- **Supabase Auth não é usado** pelo Core: uma única autoridade de identidade (GamePro ID).
- Acesso só pelo backend via `pg`. A Data API do Supabase fica fechada: RLS ligada em todas as tabelas de
  `public` sem políticas e privilégios de `anon`/`authenticated` revogados (migration 0002; teste falha se
  uma tabela nova não tiver RLS).
- Migrations SQL versionadas em `db/migrations`, aplicadas em ordem, uma vez, em transação; nunca destrutivas.
  Railway roda `preDeployCommand` antes de cada deploy.
- Testes usam PGlite (PostgreSQL real em WASM); CI também aplica as migrations num PostgreSQL 17 de servidor.
