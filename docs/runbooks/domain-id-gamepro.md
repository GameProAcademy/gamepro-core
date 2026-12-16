# Domínio do GamePro ID: hub.gamepro.gg → id.gamepro.gg

Decisão do dono (16/12/2026): o site passa a usar o padrão `id`. Autorização explícita para todas as mudanças
necessárias, incluindo DNS.

## Estado

| Item                                | Valor                                                                                        |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| Domínio novo                        | `id.gamepro.gg`, domínio customizado do serviço `core-production` (Railway)                  |
| DNS (Cloudflare, zona `gamepro.gg`) | `CNAME id → 7cjqfcuj.up.railway.app` (só DNS, sem proxy) e `TXT _railway-verify.id`          |
| `ISSUER` (produção)                 | `https://id.gamepro.gg`                                                                      |
| `LEGACY_HOSTS` (produção)           | `hub.gamepro.gg`                                                                             |
| Domínio antigo                      | Continua no Railway. Toda página redireciona com 308 para o mesmo caminho em `id.gamepro.gg` |
| Exceções do redirect                | `/v1/stripe/webhook` (a Stripe não segue redirect) e `/assets/email/*` (e-mails já enviados) |
| Webhook Live da Stripe              | URL atualizada para `https://id.gamepro.gg/v1/stripe/webhook`; mesmo segredo                 |
| Client `gamepro-account`            | Redirect URIs regravados a partir do `ISSUER` em cada boot (`ensureAccountClient`)           |

## Efeitos

- O `iss` dos tokens muda. Apps que validam o issuer precisam usar `https://id.gamepro.gg`. Na data da troca,
  nenhum app externo usava o Core em produção: o único client ativo é o painel `gamepro-account`.
- Sessões e cookies do domínio antigo não valem no novo. Quem estava logado entra de novo uma vez.
- E-mails novos usam links e logo em `id.gamepro.gg` (`HUB_ORIGIN` em `apps/core/src/mail/brand.ts`).

## Reverter

1. Volte o `ISSUER` para `https://hub.gamepro.gg` e remova `LEGACY_HOSTS`.
2. Volte a URL do webhook Live.

Os registros DNS podem ficar.
