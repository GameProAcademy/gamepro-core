# Arquitetura

## Módulos (`apps/core/src/billing/`)

| Arquivo                              | Papel                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `stripe-api.ts`                      | Cliente HTTPS mínimo da Stripe (sem SDK), versão fixa `2024-06-20`, idempotency keys                                                  |
| `routes.ts`                          | `POST /v1/stripe/webhook`, `/v1/me/entitlements`, `/v1/me/subscriptions`, `/v1/apps/:appId/entitlements`, `/v1/admin/billing/metrics` |
| `signature.ts`                       | HMAC `Stripe-Signature` sobre o corpo bruto, tolerância 300 s, rotação de segredos                                                    |
| `events.ts`                          | Grava o evento uma vez (`stripe_event_id` único)                                                                                      |
| `processor.ts`                       | Aplica eventos (savepoint, backoff, dead-letter), cria conta, vínculo, disputas, reembolsos, avisos                                   |
| `states.ts`                          | Mapa Stripe → financeiro → acesso; carência                                                                                           |
| `entitlements.ts`                    | Direitos com fontes múltiplas; política por modo (teste ≠ Live); retenção por disputa                                                 |
| `checkout.ts`                        | Checkout Session e Customer Portal (servidor)                                                                                         |
| `catalog.ts`                         | Sincronização de produtos/preços (só leitura na Stripe) e políticas de teste                                                          |
| `reconcile.ts`                       | Reconciliação com a Stripe (só leitura)                                                                                               |
| `migration.ts`                       | Simulação e importação dos assinantes legados                                                                                         |
| `account-routes.ts`                  | `/account/subscription`, checkout, portal, reivindicação, `/subscribe`                                                                |
| `admin-routes.ts`                    | `/admin/subscriptions/*`                                                                                                              |
| `rbac.ts`, `metrics.ts`, `notify.ts` | Papéis, métricas por moeda + CSV, e-mails                                                                                             |

## Fluxo de compra

1. O usuário escolhe um preço da **lista fechada** (`billing_prices.checkout_enabled`, mesmo modo do ambiente).
   O navegador envia só o ID; valor, moeda e ciclo vêm da Stripe.
2. O servidor cria a Checkout Session (com `client_reference_id` = GamePro ID quando logado) e redireciona.
3. **Nada é liberado no retorno do Checkout.** A Stripe envia `checkout.session.completed` e
   `customer.subscription.*` ao webhook; só eventos com assinatura válida mudam estado.
4. Vínculo do cliente Stripe:
   - com referência → `linked`;
   - sem referência e e-mail novo → GamePro ID criado sem senha + link de 72 h para criar a senha;
   - sem referência e e-mail que já tem conta → `pending` + link de reivindicação; só o dono logado vincula.
5. Os direitos (`entitlement_grants`) nascem das políticas `billing_access_policies` do produto **no mesmo modo**.

## Estados

`stripe_status` → `financial_status` → `access_status`:

| Stripe                        | Financeiro         | Acesso                             |
| ----------------------------- | ------------------ | ---------------------------------- |
| active                        | paid               | active                             |
| trialing                      | trial              | active                             |
| past_due                      | past_due           | grace por 7 dias, depois suspended |
| unpaid / paused               | unpaid / paused    | suspended                          |
| canceled / incomplete_expired | canceled / expired | ended                              |
| incomplete                    | pending            | none                               |

Disputa aberta (`needs_response`, `under_review`, `warning_*`) → `dispute_hold` → direitos daquela assinatura
`suspended`; ganhou → restaura; perdida → fica retida até revisão no Admin.

## Eventos tratados

`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created|updated|deleted|paused|resumed|trial_will_end`,
`invoice.created|finalized|paid|payment_succeeded|payment_failed|payment_action_required|voided|marked_uncollectible|upcoming`,
`charge.refunded`, `refund.created|updated`, `charge.refund.updated`, `charge.dispute.created|updated|closed`. Demais → `ignored`.
