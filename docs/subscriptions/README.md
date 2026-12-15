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

## E2E no staging com Stripe Test Mode (15/12/2026)

1. Endpoint de teste `we_1UmwsgH3Z2Dy2a3YN62vWQev` → `https://core-staging-a5e20f92.up.railway.app/v1/stripe/webhook`,
   com 20 eventos. O segredo está só no Railway (staging) e no cofre local; nunca foi commitado.
2. Variáveis do staging: `STRIPE_WEBHOOK_SECRET`, `STRIPE_MODE=test`, `BILLING_GRACE_DAYS=7`. O deploy aplicou a
   migration `0005`.
3. Cliente de teste `cus_Voa5ON4qQ8t4f3` (cartão de teste `pm_card_visa`) e assinatura
   `sub_1UmwvkH3Z2Dy2a3YD9EypfLF` em "GamePro - Mensal" (USD 14,90). Depois, o cancelamento.
4. Resultado:
   - log HTTP do Railway: 5 × `POST /v1/stripe/webhook → 200` (assinatura real da Stripe aceita);
   - banco do staging: 6 eventos `processed`, 0 pendentes;
   - assinatura `active/paid/active` → `canceled/ended`; histórico `->active, active>ended`;
   - 1 fatura registrada;
   - 0 direitos de acesso: cliente sem GamePro ID vinculado, e o produto de teste não tem política. Era o
     esperado.
