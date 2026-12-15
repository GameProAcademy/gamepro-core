# Plano de ativação em produção (não executado — exige aprovação explícita)

Pré-requisitos já verdes: CI, `pnpm verify`, testes de billing (dublê) e fluxo validado no staging com Test Mode.

| #   | Passo                                                                                                                                                                                                       | Quem                        | Reversível                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| 1   | Aprovar o commit a publicar e fixar `core-production` nele (`connect-service-source` + `commitSha`). O pre-deploy aplica as migrations 0005 e 0006, que só adicionam.                                       | dono aprova; Claude executa | sim (re-fixar o commit anterior; as tabelas novas ficam vazias e sem uso) |
| 2   | Criar a chave restrita **Live** `gamepro-core-production` (permissões em `operations.md`) e gravar `STRIPE_SECRET_KEY` no Railway de produção                                                               | dono                        | sim (revogar a chave)                                                     |
| 3   | `STRIPE_MODE=live`, `BILLING_GRACE_DAYS=7`, `BILLING_LEGACY_EMAILS=false`, `BILLING_LEGACY_IMPORT=disabled`                                                                                                 | Claude                      | sim                                                                       |
| 4   | Conceder `super_admin` ao dono (`cli admin:grant`) e conferir o MFA por e-mail na conta dele                                                                                                                | Claude + dono               | sim                                                                       |
| 5   | Admin → Catálogo → Sincronizar; liberar só os preços ativos do Passe CS2 PRO                                                                                                                                | dono ou Claude              | sim                                                                       |
| 6   | **Endpoint de webhook Live do Core** (novo, `https://hub.gamepro.gg/v1/stripe/webhook`, eventos de `architecture.md`) e `STRIPE_WEBHOOK_SECRET`. O webhook do WordPress continua ligado; os dois coexistem. | Claude, com aprovação       | sim (desativar o endpoint)                                                |
| 7   | Simulação Live da migração; revisar o CSV de divergências (cobrança em dobro, sem e-mail, 63 `unpaid`)                                                                                                      | dono revisa                 | sim (só leitura)                                                          |
| 8   | Importação Live com `BILLING_LEGACY_IMPORT=enabled`, sem convites; conferir as contagens e desligar a importação                                                                                            | dono aprova                 | não para contas criadas (sem e-mail enviado)                              |
| 9   | Apps passam a consultar `/v1/apps/:appId/entitlements` um a um, em paralelo ao WordPress                                                                                                                    | times dos apps              | sim                                                                       |
| 10  | Virada: `BILLING_LEGACY_EMAILS=true`, convites opcionais e **desativar o webhook do WordPress** (`we_1TN9KAH3Z2Dy2a3YU8N8m01M`)                                                                             | dono aprova                 | sim (reativar o endpoint)                                                 |

Riscos conhecidos:

- **63 assinaturas `unpaid` no Live:** hoje elas ficam `suspended` (sem acesso). Decidir se continuam assim ou se
  serão canceladas na Stripe (ação comercial, fora do Core).
- **DKIM do `gamepro.gg` ausente:** e-mails de cobrança podem cair em spam. Configurar no DNS com aprovação.
- **Plano Free do Neon:** uma única branch de snapshot. Fazer um snapshot manual antes do passo 1.
