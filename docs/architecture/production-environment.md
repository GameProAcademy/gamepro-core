# Ambiente de produção — GamePro Core

> Estado em 15/12/2026. Fonte de verdade operacional: este arquivo + `docs/CONTINUITY_CHECKPOINT.md`.

## Topologia alvo

| Peça             | Staging (existe)                                                  | Produção (alvo)                                                                         |
| ---------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Railway projeto  | `GamePro Core` (`bf5b4a88-2e8f-4a35-9f89-9cd332252eb4`)           | o mesmo projeto                                                                         |
| Railway ambiente | `staging` (`888c2db9-1f9c-4569-9788-347aabdfcc8a`)                | `production` — **não criado** (só pelo painel; ver BLOCKED)                             |
| Serviço          | `core` (`6fe0af38-def4-4db1-9c28-c7474f28bdd3`), us-east4         | `core` no ambiente `production`, us-east4, 1 réplica                                    |
| Banco            | Supabase `gamepro-core` (`cmnzbrvyxocsesmklwgw`, us-east-1, free) | Supabase **separado** — **bloqueado** (limite de 2 projetos free)                       |
| Issuer           | `https://core-staging-a5e20f92.up.railway.app`                    | temporário: domínio `*.up.railway.app` de produção; definitivo `https://hub.gamepro.gg` |
| DNS              | —                                                                 | `gamepro.gg` servido pela **Cloudflare** (registrador: Spaceship)                       |
| E-mail           | `MAIL_TRANSPORT=outbox` (nada sai)                                | `outbox` até o provedor e o domínio remetente estarem prontos                           |

## Isolamento entre ambientes

- Nenhum segredo de staging é reutilizado: `COOKIE_KEYS`, `OIDC_JWKS` e `CLIENT_SECRET_ENCRYPTION_KEY` são
  gerados de novo para produção (`node apps/core/dist/cli.js keys:generate`), direto nas variáveis do
  Railway, sem passar por logs, commits ou chat.
- `DATABASE_URL` de produção aponta para outro projeto Supabase, com role própria `core_app` (sem superuser,
  sem bypassrls), senha própria definida por verifier SCRAM.
- O client `staging-smoke` (redirect localhost) existe só no banco de staging. Em produção,
  `ALLOW_LOOPBACK_REDIRECTS` não é definida (padrão `false`): o provider nunca aceita redirect http.

## Por que o issuer definitivo só entra depois do DNS

O `ISSUER` vai dentro de todo ID token (`iss`), no discovery e nos cookies. Trocar o issuer invalida sessões e
tokens emitidos com o anterior. Por isso a produção sobe com o domínio temporário do Railway só para testes
seguros, sem usuários reais, e o `ISSUER=https://hub.gamepro.gg` é gravado **uma vez**, depois de o DNS
apontar e o certificado ser emitido (ver `runbooks/production-dns.md`). Apps integrados só recebem o issuer
definitivo.
