# RBAC do Admin

Acesso a `/admin/subscriptions` exige **todas** as condições (`admin-routes.ts`, função `guard`):

1. sessão do GamePro ID;
2. login há no máximo 12 h;
3. ao menos um papel ativo em `admin_role_assignments`, e a permissão da ação.

**MFA do admin é opcional** (decisão do dono, 15/12/2026). Cada admin pode ativá-la em
`/admin/subscriptions/security` → **Minha segurança**, que abre o fluxo de ativação de Minha conta → Segurança,
com confirmação por código. Quando a MFA está ativa, o Admin só aceita sessões em que o login usou o código
(`amr` contém `otp`). Sem MFA, o painel mostra um aviso recomendando ativar.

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

`super_admin` é permanente (decisão do dono, 16/12/2026): ninguém remove, nem a própria pessoa. A tela não
mostra o botão, a rota recusa e audita (`admin.role.revoke`, `denied`, motivo `permanent_role`), `revokeRole`
não tenta, e o gatilho da migration 0011 recusa no banco revogar, apagar ou trocar a atribuição. Desfazer exige
uma migration nova.
A CLI avisa quando a conta não tem MFA. Depois, papéis pelo próprio Admin (`/admin/subscriptions/roles`). Revogar preenche `revoked_at` (nunca apaga).
