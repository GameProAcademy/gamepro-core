# E-mails de cobrança

`src/mail/billing-templates.ts`. São 20 templates em 5 idiomas (pt-BR, pt-PT, en, es, fr), montados com os blocos e
o layout vendorizados do CS2 PRO (`src/mail/cs2pro/*`), com o logo GamePro HUB ID. O teste verifica 100
renderizações.

| Template                                   | Quando                                                       |
| ------------------------------------------ | ------------------------------------------------------------ |
| billing_subscription_started               | acesso fica ativo pela primeira vez (uma vez por assinatura) |
| billing_account_created                    | GamePro ID criado após o pagamento (link de senha, 72 h)     |
| billing_claim_subscription                 | e-mail pago já tinha conta (link de reivindicação, 7 dias)   |
| billing_payment_succeeded                  | `invoice.paid` com valor maior que zero (uma vez por fatura) |
| billing_payment_failed                     | entrada em carência (com a data limite)                      |
| billing_access_suspended                   | carência vencida, `unpaid` ou `paused`                       |
| billing_access_restored                    | volta a `active` depois de carência ou suspensão             |
| billing_subscription_canceled              | acesso encerrado                                             |
| billing_cancellation_scheduled / _reverted | `cancel_at_period_end` muda                                  |
| billing_plan_changed                       | troca de preço                                               |
| billing_renewal_upcoming                   | `invoice.upcoming`                                           |
| billing_trial_will_end                     | `customer.subscription.trial_will_end`                       |
| billing_refund_issued                      | reembolso `succeeded` (uma vez)                              |
| billing_dispute_access_paused / _restored  | disputa retém ou libera o acesso                             |
| billing_admin_dispute_alert                | para super_admin e billing_admin                             |
| billing_admin_dead_letter                  | para super_admin e billing_admin                             |
| billing_migration_welcome                  | importação com convite (opcional)                            |
| billing_payment_action_required            | 3DS ou confirmação do banco                                  |

Assinaturas legadas (`origin = legacy_wordpress`) não recebem e-mail de cliente enquanto
`BILLING_LEGACY_EMAILS=false`, para não duplicar os e-mails do WordPress. Alertas de Admin sempre saem.
Reconciliação e importação nunca geram aviso.
