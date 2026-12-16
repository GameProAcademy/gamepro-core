# Stripe Live — validação e auditoria pré-migração (16/12/2026, 03:40 UTC)

Somente leitura. Nada foi criado, alterado, cobrado, reembolsado, importado ou enviado na Stripe ou no Core.
Fontes: conector Stripe (conta `acct_1J3sDcH3Z2Dy2a3Y`, livemode), logs do Railway (projeto GamePro Core,
ambiente production), banco Neon de produção do Core e o código em `main` (`b479550`).
Este documento não contém dados pessoais nem IDs de clientes.

## 1. Chave restrita `STRIPE_SECRET_KEY` (Railway, `core-production`) — FALHOU

| Evidência                                                                                     | Resultado                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Deploy `2f2f447d` (03:33 UTC, disparado pela variável nova)                                   | FAILED: `Error: STRIPE_SECRET_KEY inválida` (`loadEnv`, `apps/core/src/env.ts:76-78`), healthcheck `/ready` não passou; a versão anterior **continuou no ar** (serviço Online) |
| Verificador `stripe-key-check` (mesmo ambiente, variável por referência; valor nunca exibido) | `prefix=mk_1J3sD len=27`, sem espaços/aspas; não casa com `^(sk\|rk)_(test\|live)_…$`                                                                                          |
| Leitura com o valor em 18 recursos (`account` … `billing_portal/configurations`)              | HTTP 401 `invalid_request_error` em todos                                                                                                                                      |

**Fato:** o valor cadastrado é o **ID** da chave restrita (`mk_…`), não o segredo (`rk_live_…`).

Permissões que o código do Core usa (`apps/core/src/billing/*.ts`):

- Products, Prices: leitura;
- Customers, Checkout Sessions, Customer portal (Billing portal), Subscriptions, Coupons, Promotion codes,
  Refunds: escrita.

## 2. Conta

GamePro, `type=standard`, país BR, moeda padrão BRL, `charges_enabled=true`, `payouts_enabled=true`, sem
requisitos pendentes; capacidades `card_payments`, `boleto_payments` e `transfers` ativas.

## 3. Catálogo Live

Produto **Passe CS2 PRO** `prod_MtQPESsspzMqbw`: **14 preços ativos** (mais 1 inativo, `price_1M9dZQ…`, BRL mensal
R$ 19,90). Todos recorrentes e `per_unit`, sem `lookup_key`, sem metadata, `tax_behavior=unspecified`.

| Mercado (nickname)     | Moeda | Mensal | Anual    | IDs (mensal / anual)                                                |
| ---------------------- | ----- | ------ | -------- | ------------------------------------------------------------------- |
| Real / Brasil          | BRL   | 19,90  | 199,90   | `price_1M9eqDH3Z2Dy2a3YN7Fjt2iB` / `price_1M9daFH3Z2Dy2a3YGBO3yhW4` |
| Euro / Europa          | EUR   | 14,90  | 149,90   | `price_1M9daeH3Z2Dy2a3YOIlXCcjR` / `price_1M9dawH3Z2Dy2a3Yie8vCs3J` |
| Dólar / Estados Unidos | USD   | 17,90  | 179,90   | `price_1T4c8LH3Z2Dy2a3Ya6we9rQr` / `price_1T4c8LH3Z2Dy2a3YBFnVS358` |
| Dólar / LATAM          | USD   | 3,99   | 39,90    | `price_1T4dv4H3Z2Dy2a3Y50poc95v` / `price_1T4dwBH3Z2Dy2a3YGq2PCUve` |
| Libras / Reino Unido   | GBP   | 12,90  | 129,90   | `price_1T4cWJH3Z2Dy2a3YPVHbhfLJ` / `price_1T4cXsH3Z2Dy2a3YYxMf7o2Y` |
| Dólar / Austrália      | AUD   | 24,90  | 249,90   | `price_1T4cqjH3Z2Dy2a3YneDpaFUi` / `price_1T4cqjH3Z2Dy2a3Y3rqjFvoa` |
| Peso / México          | MXN   | 119,00 | 1.199,00 | `price_1T4dWmH3Z2Dy2a3YTcCyyvUL` / `price_1T4dWmH3Z2Dy2a3YPh2u8GOk` |

**Observação:** são 7 mercados e **6 moedas**. O USD aparece em dois preços diferentes (EUA e LATAM, 4,5× mais
barato). O catálogo de teste assumia "7 moedas".

Outros produtos na conta: "Uniforme Jersey Manto com Desconto + Brinde" (ativo, legado) e "Subscription
Payment Form" (inativo). Ficam fora do Passe.

## 4. Webhooks Live existentes (não alterados)

| ID                            | URL                                                                 | Estado      | API        | Eventos        |
| ----------------------------- | ------------------------------------------------------------------- | ----------- | ---------- | -------------- |
| `we_1TN9KAH3Z2Dy2a3YU8N8m01M` | `https://hub.gamepro.academy/wp-json/uap/v2/stripe` (WordPress/UAP) | **enabled** | 2020-08-27 | todos os tipos |
| `we_1Rm69lH3Z2Dy2a3YttpZitnM` | `https://gamepro.academy/wp-json/uap/v2/stripe`                     | disabled    | padrão     | todos os tipos |

## 5. Assinaturas Live (107, lidas por completo, 2 páginas)

| Status             | Qtde | Detalhe                                                                        |
| ------------------ | ---- | ------------------------------------------------------------------------------ |
| active             | 8    | todas BRL: 5 mensais (1 com `cancel_at_period_end`) e 3 anuais                 |
| past_due           | 1    | BRL mensal                                                                     |
| unpaid             | 69   | 62 BRL mensal, 1 BRL anual, 6 EUR mensal; início entre 2025-08-09 e 2026-08-07 |
| canceled           | 14   | —                                                                              |
| incomplete_expired | 15   | —                                                                              |

- Todas são do Passe CS2 PRO, com 1 item e `charge_automatically`; nenhuma tem desconto ou metadata.
- **Nenhum vínculo com o WordPress na Stripe:** a ligação com o usuário só pode vir do e-mail do cliente, como o
  módulo `apps/core/src/billing/migration.ts` já prevê.
- Página 1: 100 clientes distintos, nenhum com mais de uma assinatura.

**Faturas em aberto:** 75, de 73 clientes, emitidas entre 2022-12-24 e 2026-12-15. São 68 em BRL
(R$ 1.533,20) e 7 em EUR (€ 104,30), com até 4 tentativas e 1 nova tentativa automática agendada.

## 6. Core de produção (Neon `steep-sound-93144951`)

- Migrations 0001–0007 aplicadas, só o schema `public`.
- `billing_products`, `billing_prices`, `billing_customers`, `billing_subscriptions` e `stripe_webhook_events`:
  todas com **0** linhas.
- `checkout_enabled` vale `false` por padrão (`db/migrations/0005_billing_entitlements.sql:62`), e a
  sincronização do catálogo não o liga (`apps/core/src/billing/catalog.ts`).

**Fato provado no código:** corrigir a chave **não** habilita venda. `POST /subscribe` só aceita preços de
`sellablePrices()` (`catalog.ts:111-122`, `checkout_enabled and active and livemode`), e liberar cada preço é uma
ação manual de admin. As travas `BILLING_LEGACY_IMPORT=disabled` e `BILLING_LEGACY_EMAILS=false` são os padrões
(`env.ts:47-49`).

## 7. Webhook Live do Core — preparado, NÃO criado

- **URL:** `https://hub.gamepro.gg/v1/stripe/webhook`. A rota responde 404 enquanto não houver
  `STRIPE_WEBHOOK_SECRET` (`routes.ts:94`).
- **Eventos tratados** (`processor.ts:734-781`), 25 no total:
  - `customer.subscription.{created, updated, deleted, paused, resumed, trial_will_end}`;
  - `checkout.session.{completed, async_payment_succeeded}`;
  - `invoice.{created, finalized, paid, payment_succeeded, payment_failed, payment_action_required, voided,
marked_uncollectible, upcoming}`;
  - `charge.refunded`, `refund.{created, updated}`, `charge.refund.updated`;
  - `charge.dispute.{created, updated, closed}`.
- **Risco que impede criar agora:** o webhook recebe os eventos de **toda** a conta. `applySubscription`
  (`processor.ts:229-330`) grava cliente, assinatura, itens e histórico das 107 assinaturas legadas no Core à
  medida que os eventos chegam, com `origin='stripe'` (não `legacy_wordpress`). Isso seria uma migração parcial
  e não auditada antes da simulação.
