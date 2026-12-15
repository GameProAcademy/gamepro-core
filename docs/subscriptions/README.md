# GamePro Subscriptions & Billing 1.0

Fontes da verdade: a **Stripe** para o financeiro, o **GamePro ID** para a identidade e o módulo Subscriptions
do Core (`apps/core/src/billing/`) como controlador comercial. Decisões em `docs/adr/0011-subscriptions-billing.md`.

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

## Validação no staging (15/12/2026)

Ambiente: `https://core-staging-a5e20f92.up.railway.app`, banco Neon `dawn-tooth-48165279`, Stripe Test Mode.

| Verificação                                                                  | Resultado | Evidência                                                                                                                                            |
| ---------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrations 0005, 0006 (×2) e 0007 aplicadas                                  | PASS      | `schema_migrations` no Neon; 0 tabelas sem `core_app_runtime` depois da 0007                                                                         |
| `STRIPE_SECRET_KEY` de teste aceita (`loadEnv` exige o mesmo modo)           | PASS      | deploy `f3d31a53` SUCCESS depois do commit da variável que estava em staged changes                                                                  |
| Webhook real da Stripe → processamento                                       | PASS      | 6 eventos `processed` (assinatura de teste `sub_1UmwvkH3Z2Dy2a3YD9EypfLF`)                                                                           |
| Página `/subscribe` com 14 preços do Passe CS2 PRO (7 moedas × mensal/anual) | PASS      | navegador embutido                                                                                                                                   |
| Checkout Session real criada pelo servidor                                   | PASS      | `cs_test_b0WO7ppN…` BRL 19,90, `metadata.gamepro_origin=core`, URLs de sucesso e cancelamento do staging; o navegador chegou a `checkout.stripe.com` |
| Pagamento com cartão de teste                                                | PENDENTE  | o Claude não digita dados de cartão: precisa do dono (`4242 4242 4242 4242`)                                                                         |
| Admin no staging pelo navegador                                              | PENDENTE  | exige login com MFA; o código vai por e-mail real (SMTP) e o Claude não lê caixas de e-mail. Coberto por testes automatizados                        |

O catálogo do staging foi gravado por SQL com os mesmos valores lidos da Stripe Test Mode (equivalente ao botão
**Sincronizar**, que precisa de um admin com MFA). As políticas de teste foram criadas por SQL, equivalente a
`cli billing:seed-test-policies`.

Defeitos encontrados e corrigidos no staging:

- **#26:** colisão de duas migrations `0006_*` (PR #24 paralelo) deixou 5 tabelas sem a policy de runtime.
- **#27:** `Referrer-Policy: no-referrer` faz o navegador enviar `Origin: null` nos POST do próprio site, e as
  checagens de origem recusavam com 403. Isso afetava também `/account/security/mfa/*`.
- **#28:** a CSP `form-action 'self'` bloqueava o redirecionamento para `checkout.stripe.com`.
