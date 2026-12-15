# GamePro Subscriptions & Billing 1.0

Fontes da verdade: a **Stripe** para o financeiro, o **GamePro ID** para a identidade e o módulo Subscriptions
do Core (`apps/core/src/billing/`) como controlador comercial. Decisões em `docs/adr/0010-subscriptions-billing.md`.

| Documento                                            | Conteúdo                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| [architecture.md](architecture.md)                   | Fluxos, módulos, estados, eventos tratados                        |
| [rbac.md](rbac.md)                                   | Papéis, matriz de permissões e MFA do Admin                       |
| [operations.md](operations.md)                       | Variáveis, catálogo, reconciliação, dead-letter, CLI              |
| [migration-wordpress.md](migration-wordpress.md)     | Auditoria, simulação e importação dos assinantes do WordPress/UAP |
| [production-activation.md](production-activation.md) | Plano de ativação em produção (exige aprovação)                   |
| [emails.md](emails.md)                               | Os 20 e-mails × 5 idiomas e quando são enviados                   |

## Estado

| Parte                                                            | Estado                                    | Evidência                                                                           |
| ---------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| Gate 0                                                           | PASS                                      | `docs/audits/subscriptions-gate-0.md`                                               |
| Modelo de dados (0005, 0006) com RLS                             | PASS                                      | `db/migrations/0005_*`, `0006_*`; `test/database.test.ts`; CI `migrations-postgres` |
| Webhook (assinatura, idempotência, modo)                         | PASS                                      | `test/billing.test.ts`; staging com Stripe Test Mode real                           |
| Processador (fora de ordem, dead-letter, savepoint)              | PASS                                      | `test/billing.test.ts`                                                              |
| Estados e carência de 7 dias                                     | PASS                                      | `src/billing/states.ts`; testes                                                     |
| Checkout pelo servidor (lista fechada de preços)                 | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| GamePro ID criado após pagamento confirmado                      | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Vínculo seguro (reivindicação pelo dono)                         | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Customer Portal                                                  | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Reconciliação (manual + a cada 6 h)                              | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Admin `/admin/subscriptions` + RBAC + MFA                        | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Área do assinante `/account/subscription`                        | PASS                                      | `test/billing-full.test.ts`                                                         |
| Cupons/promo codes, reembolsos com justificativa, disputas       | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Entitlements para todos os apps + `/v1/apps/:appId/entitlements` | PASS                                      | testes                                                                              |
| E-mails 20 × 5 no layout CS2 PRO                                 | PASS                                      | `test/billing-full.test.ts`                                                         |
| Migração WordPress (simulação, importação idempotente)           | PASS (dublê)                              | `test/billing-full.test.ts`                                                         |
| Relatórios CSV e métricas por moeda                              | PASS                                      | testes                                                                              |
| Fluxo completo no staging com Checkout real (Test Mode)          | depende de `STRIPE_SECRET_KEY` no staging | ver `operations.md`                                                                 |
| Produção                                                         | NÃO ATIVADO                               | `production-activation.md`                                                          |

"Dublê" = Stripe simulada nos testes (`FakeStripe` em `test/billing-full.test.ts`), sem rede.
