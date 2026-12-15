# Runbook — rollback de produção

## Código

1. Railway → projeto `GamePro Core` → ambiente `production` → serviço `core` → Deployments.
2. Escolher o último deploy `SUCCESS` bom → **Rollback** (ou, pela API/MCP, `redeploy` com o `deploymentId`).
3. Conferir `/health` e `/ready` = 200 e o smoke seguro.

O rollback de código é seguro porque as migrations são só aditivas: a versão anterior funciona com o schema
novo. `/ready` recusa tráfego só quando o build é **mais novo** que o banco, nunca o contrário.

## Banco

- Nunca reverter migration aplicada. Correção = nova migration aditiva.
- Plano free do Supabase: backup diário, sem PITR, restauração **não testada** (lacuna registrada na
  auditoria). Antes de dados reais em produção, decidir plano/backup e testar uma restauração.

## Segredos

- `COOKIE_KEYS`: girar adicionando a nova **no início** da lista e mantendo a antiga até as sessões expirarem.
- `OIDC_JWKS`: girar publicando a nova chave junto com a antiga (o JWKS aceita várias) e removendo a antiga
  depois de 1 h (vida do ID token).
- `CLIENT_SECRET_ENCRYPTION_KEY`: não girar sem re-cifrar os segredos dos clients confidenciais.

## Domínio

Remover o CNAME `hub` na Cloudflare tira o domínio do ar sem afetar o serviço; o domínio temporário do
Railway continua funcionando para diagnóstico.
