# Operação

## Variáveis (Railway)

| Variável                      | Staging                                         | Produção                                                    |
| ----------------------------- | ----------------------------------------------- | ----------------------------------------------------------- |
| `STRIPE_MODE`                 | `test`                                          | `live`                                                      |
| `STRIPE_WEBHOOK_SECRET`       | `whsec_…` do endpoint de teste                  | `whsec_…` do endpoint Live do Core (criar só com aprovação) |
| `STRIPE_SECRET_KEY`           | `rk_test_…` restrita (o dono cria no Dashboard) | `rk_live_…` restrita (com aprovação)                        |
| `STRIPE_PORTAL_CONFIGURATION` | `bpc_…` de teste (opcional)                     | `bpc_…` Live (opcional)                                     |
| `BILLING_GRACE_DAYS`          | `7`                                             | `7`                                                         |
| `BILLING_LEGACY_EMAILS`       | `false`                                         | `false` até desligar o WordPress                            |
| `BILLING_LEGACY_IMPORT`       | `enabled`                                       | `disabled` até aprovação                                    |

`loadEnv` recusa chave de modo diferente de `STRIPE_MODE` (ex.: `rk_live_` no staging).

Permissões da chave restrita:

- **Write:** Checkout Sessions, Customers, Subscriptions, Customer portal, Coupons, Promotion codes, Refunds,
  Disputes.
- **Read:** Products, Prices, Invoices, Charges, Payment Intents, Events.

## Catálogo

1. Admin → Catálogo → **Sincronizar com a Stripe**. Copia produtos e preços; nunca escreve na Stripe.
2. Libere para venda (**Não — vender**) só os preços do Passe CS2 PRO.
3. Políticas: Passe CS2 PRO Live (`prod_MtQPESsspzMqbw`) → `cs2pro`, `academy` e `community` (migration 0005).
   Espelho de teste (`prod_VodPVzv2LLu9ze`): `cli billing:seed-test-policies`, recusado com `STRIPE_MODE=live`.

Catálogo de teste (criado em 15/12/2026, 14 preços com `lookup_key` `cs2pro_pass_<região>_<ciclo>`):

| Região    | Mensal | Anual   |
| --------- | ------ | ------- |
| BRL       | 19,90  | 199,90  |
| EUR       | 14,90  | 149,90  |
| USD EUA   | 17,90  | 179,90  |
| USD LATAM | 3,99   | 39,90   |
| GBP       | 12,90  | 129,90  |
| AUD       | 24,90  | 249,90  |
| MXN       | 119,00 | 1199,00 |

São os mesmos valores do Live auditado no Gate 0. Os produtos de teste antigos ("GamePro - Mensal" e "GamePro
Anual") foram preservados.

## Rotinas

- **Processador:** a cada 10 s. **Carência vencida:** a cada 10 s.
- **Reconciliação:** a cada 6 h, se houver chave, e pelo botão no Admin.
- **Dead-letter:** depois da 8ª falha o evento fica `dead` e os admins recebem um alerta. Para reprocessar, use
  Admin → Eventos.
- **Reembolsos:** só no Admin (Financeiro), com justificativa de pelo menos 10 caracteres e limitados ao saldo da
  fatura. Usam idempotency key `refund-<pedido>`.
