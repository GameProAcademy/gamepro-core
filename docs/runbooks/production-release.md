# Runbook — publicar em produção (com aprovação explícita)

Política desde 15/12/2026 (decisão do dono):

- merge na `main` → **staging** publica sozinho (serviço `core`, ambiente `staging`, segue a branch);
- **produção não publica sozinha**: o serviço `core-production` está **fixado num commit** (`commitSha`). Pushes na
  `main` não geram deploy nele (o Railway só constrói o commit fixado).

## Como funciona

Railway → serviço `core-production` → fonte `GameProAcademy/gamepro-core`, branch `main`, **commit fixado**.
Configurado com `connect-service-source` + `commitSha` (API do Railway). O staging não foi alterado.

## Publicar uma versão (só com aprovação do dono, por versão)

1. A versão está na `main`, com CI verde, e foi validada no staging (`smoke-staging.ts`,
   `smoke-staging-mfa.ts`, e o que mais o PR exigir).
2. O dono aprova, por escrito, **o commit X** para produção.
3. Fixar a produção no commit X (Railway: conectar a fonte com o SHA completo X). O Railway constrói X; o
   pre-deploy aplica as migrations pela conexão direta; o healthcheck `/ready` precisa passar.
4. Conferir `https://hub.gamepro.gg/health`, `/ready`, discovery e JWKS; registrar commit e deploy no checkpoint.

**Não** reconectar a fonte sem `commitSha`: isso religaria o deploy automático da produção.

## Rollback

Fixar de novo no SHA anterior (ou usar "Rollback" no deploy anterior). As migrations são só aditivas, então a
versão anterior roda sobre o schema novo (`production-rollback.md`).

## Prova (15/12/2026)

Com a produção fixada em `994a2546d6bd…`, o merge do PR da auditoria final na `main` gerou deploy **só** no
staging; a produção continuou no mesmo commit (ver `docs/audits/2026-12-15-staging-audit.md`).
