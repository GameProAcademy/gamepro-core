# RBAC do Admin

Acesso a `/admin/subscriptions` exige **todas** as condições (`admin-routes.ts`, função `guard`):

1. sessão do GamePro ID;
2. conta com MFA por e-mail ligada **e** login feito com o código (`amr` contém `otp`);
3. login há no máximo 12 h;
4. ao menos um papel ativo em `admin_role_assignments`, e a permissão da ação.

POSTs também exigem `Origin` do próprio GamePro ID e o token anti-CSRF do formulário (HMAC da sessão).
Toda negação e toda ação ficam em `audit_logs`.

| Permissão                              | super_admin | billing_admin | billing_support | finance_readonly | subscription_manager | auditor |
| -------------------------------------- | :---------: | :-----------: | :-------------: | :--------------: | :------------------: | :-----: |
| ver painel e listas                    |      ✓      |       ✓       |        ✓        |        ✓         |          ✓           |    ✓    |
| financeiro e relatórios CSV            |      ✓      |       ✓       |                 |        ✓         |                      |    ✓    |
| vincular/desvincular cliente           |      ✓      |       ✓       |        ✓        |                  |                      |         |
| cancelar/retomar assinatura            |      ✓      |       ✓       |                 |                  |          ✓           |         |
| catálogo e políticas de acesso         |      ✓      |       ✓       |                 |                  |                      |         |
| cupons e promo codes                   |      ✓      |       ✓       |                 |                  |          ✓           |         |
| **reembolso**                          |      ✓      |       ✓       |                 |                  |                      |         |
| revisar disputa                        |      ✓      |       ✓       |                 |                  |                      |         |
| entitlement manual                     |      ✓      |       ✓       |                 |                  |                      |         |
| reprocessar evento / reconciliar       |      ✓      |       ✓       |                 |                  |                      |         |
| configurações (trial, checkout aberto) |      ✓      |       ✓       |                 |                  |                      |         |
| migração WordPress                     |      ✓      |               |                 |                  |                      |         |
| papéis                                 |      ✓      |               |                 |                  |                      |         |

Primeiro `super_admin`: `pnpm --filter @gamepro/core cli admin:grant <email> super_admin` (com `DATABASE_URL`).
Depois, papéis pelo próprio Admin (`/admin/subscriptions/roles`). Revogar preenche `revoked_at` (nunca apaga).
