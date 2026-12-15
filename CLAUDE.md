# Instruções para agentes

1. Leia `docs/CONTINUITY_CHECKPOINT.md` primeiro e confira com o estado real do GitHub.
2. Antes de cada commit/PR: `pnpm verify` (format, lint, typecheck, testes, audit, build). Não desligue regras,
   não use `any`, não reduza testes.
3. Toda tabela nova em `public` precisa de RLS (há teste). Migrations nunca destrutivas.
4. Nunca operar o Lovable nem tocar nos bancos do CS2 PRO ou da Academy. Nunca commitar segredos.
5. Atualize o checkpoint ao fim de cada etapa relevante.
