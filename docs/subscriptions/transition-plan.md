# Plano de transição WordPress → GamePro Core (cobrança e acesso)

Estado em 21/12/2026. Cada passo marcado **DONO** exige autorização explícita; nenhum foi executado.

## Onde estamos

| Peça                              | Estado                                                                     | Evidência                                                      |
| --------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Webhook Live do Core `we_1UnAH2…` | ligado, 27 eventos (3 adicionados em 21/12)                                | Stripe API `PostWebhookEndpoints…`                             |
| Webhook do WordPress `we_1TN9KA…` | **ligado, intocado**                                                       | Stripe API                                                     |
| Espelho Core × Stripe Live        | 107 assinaturas, bate por status                                           | `docs/audits/2026-12-21-global-billing-identity-audit.md` §2.3 |
| Plano "Passe GamePro"             | 14 preços ativos, 7 mercados; nada à venda                                 | `gamepro_plan_prices`, histórico id 2                          |
| Simulação oficial                 | run #1 (21/12 10:43 UTC): 98 record_only, 5 create, 2 link→claim, 2 review | `billing_migration_runs`                                       |
| Importação                        | **bloqueada** (`BILLING_LEGACY_IMPORT` ≠ `enabled`)                        | Admin › Migração                                               |
| Paywall Academy                   | pronto, `access_mode = open`                                               | academy `supabase/tests/gamepro_paywall.sql` 16/16             |
| Paywall Insights                  | pronto, `insights_mode = open`                                             | cs2-pro-hub migration `20261221110000` (12/12)                 |
| Checkout Live                     | fechado (0 preços `checkout_enabled`)                                      | `billing_prices`                                               |

## Regras da importação (decisão do dono, 21/12)

- Só assinaturas **active** e **past_due** (carência) são vinculadas e geram direitos. `unpaid` (69),
  canceladas (14) e expiradas (15) ficam só no espelho, sem acesso, sem cancelar nada na Stripe.
- E-mail sem GamePro ID → conta criada sem senha (sem e-mail se os convites estiverem desligados).
- E-mail que já tem GamePro ID → **pendente**; o titular confirma no painel logado com o e-mail verificado
  (`/account/subscription`, método `claim`). Nunca vínculo só por e-mail.
- Cobrança em dobro (`sub_1U0AFwH3…` e `sub_1U0ABwH3…`): ação `review`, nada é vinculado até decisão.
- GamePro ID sem assinatura Stripe relacionável → direito **manual** `all_access` nas plataformas
  (Admin › Acessos concedidos), com justificativa. Lista proposta no relatório do dry-run.

## Prevenção de cobrança duplicada durante a convivência

1. O Core não cria assinatura enquanto o checkout Live estiver fechado; o WordPress continua sendo o único
   lugar de venda até a virada.
2. Na virada, o Core passa a vender e o botão de venda do WordPress sai do ar no mesmo momento.
3. Logado: o Core recusa segundo checkout do mesmo produto (`already_subscribed`). Visitante: a Stripe pode
   receber dois checkouts com o mesmo e-mail. **Pendente:** alerta automático de e-mail com duas assinaturas
   vivas; hoje a simulação da migração aponta (`email_com_varias_assinaturas_vivas` → `review`).
4. A importação nunca cria, altera ou cancela assinatura na Stripe (teste: `stripe.writes()` inalterado).

## Sequência

| #   | Passo                                                                                               | Quem                          | Reversível                        |
| --- | --------------------------------------------------------------------------------------------------- | ----------------------------- | --------------------------------- |
| 1   | Revisar o relatório do dry-run e decidir a cobrança em dobro                                        | DONO                          | —                                 |
| 2   | Importação Live com convites **desligados** (`BILLING_LEGACY_IMPORT=enabled` só durante a execução) | DONO autoriza, Claude executa | contas criadas ficam (sem e-mail) |
| 3   | Conferir: 9 vivas → direitos; pendentes = e-mails com GamePro ID; reconciliação sem divergência     | Claude                        | leitura                           |
| 4   | Conceder direito manual aos GamePro ID sem assinatura (lista do relatório)                          | DONO autoriza                 | sim (revogar)                     |
| 5   | Ligar paywall: Academy `access_mode='gamepro'`; Insights `insights_mode='gamepro'` (runbook)        | DONO                          | sim (voltar para `open`)          |
| 6   | Abrir checkout Live (liberar os 14 preços no Admin › Catálogo)                                      | DONO                          | sim                               |
| 7   | Convites/boas-vindas aos assinantes (e-mail em massa)                                               | DONO                          | não                               |
| 8   | Desligar o webhook do WordPress depois de 7 dias sem divergência                                    | DONO                          | sim (religar)                     |

## Runbook — ligar e desligar o paywall

Academy (Supabase `yojkjzrcjmhrzqsfpkwp`):

```sql
update public.app_settings set value = '"gamepro"', updated_at = now() where key = 'access_mode'; -- ligar
update public.app_settings set value = '"open"', updated_at = now() where key = 'access_mode';    -- desligar
```

CS2 INSIGHTS (Supabase `wnrqnkvuclvtfdkuuabs`):

```sql
update public.gamepro_access_settings set value = 'gamepro', updated_at = now() where key = 'insights_mode';
update public.gamepro_access_settings set value = 'open', updated_at = now() where key = 'insights_mode';
```

Antes de ligar: todo assinante vivo e todo GamePro ID com direito manual precisam ter recebido o aviso
`entitlements.update` (Admin › Eventos do Core: `product_events` `delivered`). Equipe (admin/editor/
instrutor na Academy; admin/admin_master no Insights) tem acesso sempre.

Limitação conhecida: no Insights o processamento de demos não é bloqueado no servidor, porque
`pipeline.functions.ts` faz parte do fluxo `/upload` congelado (26/11/2026). A área autenticada e o AI Coach
são bloqueados. Bloquear o processamento exige autorização para mexer nesse arquivo.
