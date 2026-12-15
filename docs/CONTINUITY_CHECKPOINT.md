# Checkpoint de continuidade — GamePro Core

> Toda sessão começa aqui, confere com o estado real do GitHub (o real prevalece) e atualiza este arquivo
> ao fim de cada etapa relevante.

## Estado atual (2026-12-15)

- `main` @ `221bc7c`: PR #1 (fundação + núcleo OIDC) mergeado com CI verde, aprovado pelo dono.
- PR #2 `feat/staging-db-tls`: TLS do banco verificado com a CA raiz do Supabase (`apps/core/certs`).
- **Supabase do Core**: projeto `gamepro-core` (ref `cmnzbrvyxocsesmklwgw`, us-east-1, org GamePro, free).
  Papel de aplicação `core_app` (login, sem superuser/bypassrls; `usage, create` em `public`), criado com
  verificador SCRAM — a senha em claro nunca foi enviada ao SQL. Nenhuma migration aplicada ainda.
- **Railway**: projeto "GamePro Core" (`bf5b4a88-…`), ambiente `staging`, serviço `core` (`6fe0af38-…`),
  região us-east4, saída IPv6 ligada (host direto do Supabase é IPv6), domínio
  `https://core-staging-a5e20f92.up.railway.app`. Variáveis não secretas definidas (NODE_ENV, PORT=8080,
  ISSUER, DATABASE_SSL). **Sem fonte conectada e sem deploy** até as variáveis secretas existirem.
- **Bloqueio atual**: `DATABASE_URL`, `OIDC_JWKS`, `COOKIE_KEYS`, `CLIENT_SECRET_ENCRYPTION_KEY` e
  `DATABASE_SSL_CA=supabase` ainda não estão no Railway (ver `operations/external-actions.md`, item 0).

## Regras do dono para este projeto

- Nunca operar o Lovable; não tocar no banco Lovable do CS2 PRO; não misturar com a infra da Academy.
- Sem gastos/planos pagos sem autorização; sem mudanças de DNS sem validação prévia.
- Nenhuma funcionalidade "concluída" sem teste e validação; nunca simular sucesso.

## Próximos passos

1. Merge do PR de fundação com CI verde.
2. Provisionar Supabase do Core (free) e projeto Railway "GamePro Core" (staging), aplicar migrations, health check.
3. Fase 2 restante: verificação de e-mail, recuperação de senha, MFA/TOTP + recovery codes, passkeys, sessões/dispositivos, área de conta.
4. Fase 3: `/v1` + entitlements.
