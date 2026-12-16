# Administração de membros (/account/admin)

Área da equipe dentro do painel da conta. Código em `apps/core/src/admin/members.ts`; migration
`db/migrations/0010_members_admin.sql`; testes em `apps/core/test/members-admin.test.ts`.

## Acesso

| Papel          | Ver membros | Ver IPs | Agir (bloquear, criar, sessões, MFA, perfil) | Notas |
| -------------- | ----------- | ------- | -------------------------------------------- | ----- |
| `super_admin`  | sim         | sim     | sim, inclusive sobre a equipe                | sim   |
| `user_admin`   | sim         | sim     | sim, exceto sobre quem tem papel             | sim   |
| `user_support` | sim         | não     | não                                          | sim   |
| `auditor`      | sim         | sim     | não                                          | sim   |

Conceder um papel: `pnpm --filter @gamepro/core cli admin:grant <email> user_admin` (com `DATABASE_URL`) (ou pelo Admin de cobrança,
em Papéis, com `super_admin`).

Exigências:

- as mesmas do Admin de cobrança: login com o código, se a MFA estiver ligada, e sessão com até 12 h;
- todo POST exige mesma origem e token anti-CSRF;
- ninguém age sobre a própria conta.

## O que fica registrado

- `users.signup_ip`, `users.last_ip` e `users.last_login_at`, atualizados pelo `audit()` em cadastro, login,
  link de acesso e código MFA. Um login com MFA pendente só conta depois do código. O histórico anterior veio
  da trilha de auditoria.
- Bloqueio: `status='suspended'`, `blocked_at`, `blocked_by` e `block_reason`. Todas as sessões e tokens do
  membro (`oidc_payloads`) são apagados na hora.
- Cada ação gera `audit_logs` com `action='admin.member.*'`, `target_id` igual ao usuário, IP e user agent da
  equipe. Abrir uma ficha (que mostra IP) também é auditado (`admin.member.view`), assim como exportar CSV.

## Fora do escopo, de propósito

- **Entrar como o usuário (impersonar):** risco alto e trilha confusa.
- **Apagar conta:** destrói histórico. Bloqueie em vez de apagar.
