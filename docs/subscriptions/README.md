# GamePro Subscriptions & Billing — estado

| Parte                                               | Estado                              | Evidência                                                              |
| --------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------- |
| Gate 0                                              | PASS                                | `docs/audits/subscriptions-gate-0.md`                                  |
| Modelo de dados com RLS                             | PASS (PGlite)                       | `db/migrations/0005_billing_entitlements.sql`; `test/database.test.ts` |
| Webhook: assinatura, idempotência, modo             | PASS (eventos assinados localmente) | `test/billing.test.ts`                                                 |
| Processador, fora de ordem, dead-letter             | PASS (local)                        | `test/billing.test.ts`                                                 |
| Mapa de estados e carência de 7 dias                | PASS (local)                        | `src/billing/states.ts`; testes                                        |
| Entitlements e `/v1/me/*`                           | PASS (local)                        | `test/billing.test.ts`                                                 |
| Checkout Session e criação automática de GamePro ID | NOT STARTED                         | —                                                                      |
| Customer Portal                                     | NOT STARTED                         | —                                                                      |
| Reconciliação                                       | PARTIAL (tabela pronta, job não)    | —                                                                      |
| Admin `/admin/subscriptions` + RBAC/MFA             | PARTIAL (tabela de papéis pronta)   | —                                                                      |
| Área do assinante `/account/subscription`           | NOT STARTED                         | —                                                                      |
| E-mails de cobrança (20 × 5)                        | NOT STARTED                         | —                                                                      |
| Importação dos assinantes do WordPress              | NOT STARTED                         | decisão: o Core assume                                                 |
| Staging com Stripe Test Mode (E2E)                  | NOT STARTED                         | Test Mode conectado em 15/12/2026                                      |
| Produção                                            | NOT STARTED                         | exige aprovação explícita                                              |

## Variáveis

- `STRIPE_WEBHOOK_SECRET`: `whsec_…`, separadas por vírgula para rotação. Sem ela, o webhook responde 404.
- `STRIPE_MODE`: `test` (padrão) ou `live`.
- `BILLING_GRACE_DAYS`: padrão `7`.
