# Ambiente de produção — GamePro Core

> Estado em 15/12/2026. Fonte de verdade operacional: este arquivo + `docs/CONTINUITY_CHECKPOINT.md`.

## Topologia

| Peça             | Staging                                                     | Produção                                                                                                   |
| ---------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Railway projeto  | `GamePro Core` (`bf5b4a88-2e8f-4a35-9f89-9cd332252eb4`)     | o mesmo projeto                                                                                            |
| Railway ambiente | `staging` (`888c2db9-1f9c-4569-9788-347aabdfcc8a`)          | `production` (`5154e1be-8eea-473c-af32-086d3748ea01`), criado pelo dono                                    |
| Serviço          | `core` (`6fe0af38-def4-4db1-9c28-c7474f28bdd3`)             | `core-production` (`f389461d-36ac-434d-8a52-4bf640037ae1`); o nome `core` já era do staging                |
| Região           | us-east4, 1 réplica                                         | us-east4, 1 réplica, limite 0,5 GB / 1 vCPU                                                                |
| Banco            | Supabase `gamepro-core` (`cmnzbrvyxocsesmklwgw`, us-east-1) | **Neon** `gamepro-core-production` (`steep-sound-93144951`, aws-us-east-1) — `runbooks/neon-production.md` |
| URL temporária   | `https://core-staging-a5e20f92.up.railway.app`              | `https://core-production-production-cc3ed162.up.railway.app`                                               |
| Issuer           | a própria URL do staging                                    | `https://hub.gamepro.gg` (definitivo desde o 1º deploy, sem usuários reais)                                |
| DNS              | —                                                           | `gamepro.gg` na **Cloudflare** (registrador Spaceship); registros pendentes com o dono                     |
| E-mail           | `MAIL_TRANSPORT=outbox`                                     | `MAIL_TRANSPORT=outbox` (nada sai)                                                                         |

## Isolamento

- Segredos de produção gerados de novo (`keys:generate`) e conferidos como diferentes dos do staging antes de
  gravar. Nenhum valor passou por commit, log ou chat.
- Banco em outro provedor e projeto; role `core_app` própria. Staging, Academy e CS2 PRO usam outros
  bancos (Supabase do Core, Supabase da Academy, Lovable Cloud): a produção só conhece o host Neon dela.
- Sem `ALLOW_LOOPBACK_REDIRECTS` em produção: `http://localhost` é recusado mesmo se estiver no banco
  (provado em produção com um client de teste, hoje desativado).

## Issuer definitivo antes do DNS

O dono pediu `ISSUER=https://hub.gamepro.gg` desde o início. Como não há usuários nem apps integrados, isso
evita trocar o issuer depois (o que invalidaria sessões e tokens). Consequências até o DNS existir:

- o discovery anuncia `issuer: https://hub.gamepro.gg`, com endpoints na URL que recebeu a requisição;
- links de e-mail e o redirect do painel (`/account/callback`) apontam para `hub.gamepro.gg`, que ainda não
  resolve: o painel só funciona de ponta a ponta depois do DNS;
- nenhum app deve ser integrado à produção antes do certificado de `hub.gamepro.gg` ser emitido.
