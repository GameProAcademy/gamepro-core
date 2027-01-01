# Administração de membros (/account/admin)

Área da equipe dentro do painel da conta. Código em `apps/core/src/admin/members.ts`; migration
`db/migrations/0010_members_admin.sql`; testes em `apps/core/test/members-admin.test.ts`.

## Acesso

| Função         | Ver membros | Ver IPs | Agir (bloquear, criar, sessões, MFA, perfil) | Notas |
| -------------- | ----------- | ------- | -------------------------------------------- | ----- |
| `super_admin`  | sim         | sim     | sim, inclusive sobre a equipe                | sim   |
| `user_admin`   | sim         | sim     | sim, exceto sobre quem tem função            | sim   |
| `user_support` | sim         | não     | não                                          | sim   |
| `auditor`      | sim         | sim     | não                                          | sim   |

Dar uma função: em Sistema → Funções da equipe (só `super_admin`), ou pela CLI
`pnpm --filter @gamepro/core cli admin:grant <email> user_admin` (com `DATABASE_URL`).

Exigências:

- as mesmas do Admin de cobrança: login com o código, se a MFA estiver ligada, e sessão com até 12 h;
- todo POST exige mesma origem e token anti-CSRF;
- ninguém age sobre a própria conta.

## Menu da equipe e idioma

- Tudo fica na barra lateral do painel da conta: Administração (Painel admin, Membros) e dois submenus,
  Cobrança (visão geral, clientes, assinaturas, planos e acessos, cupons, faturas e reembolsos, disputas,
  acessos concedidos, relatórios, configurações de venda) e Sistema (funções da equipe, registro de
  auditoria, eventos da Stripe, reconciliação, migração WordPress). Definição em `apps/core/src/admin/nav.ts`;
  cada item só aparece para quem tem a permissão, e a rota confere de novo.
- O endereço antigo `/admin/subscriptions/security` leva para `/account/security` (a segurança da conta fica
  num lugar só).
- Os textos da equipe seguem o seletor de idioma do topo (cookie `gamepro_locale`, acima do idioma do perfil).
  Frases em pt-BR passam pela função `a` (`apps/core/src/i18n/admin-text.ts`) e as traduções ficam em
  `apps/core/src/i18n/admin-translations.ts`. O teste `admin-unified.test.ts` falha se faltar tradução em en,
  es ou fr para qualquer frase usada.

## Pagamento e acesso na lista

- Filtro Pagamento: `Pagos` tem assinatura vigente já cobrada (em dia ou em carência); `No teste grátis` está nos dias grátis;
  `Gratuitos` é o resto, inclusive quem o admin liberou sem pagar.
- Cada tag colorida ao lado do status é um produto em que a pessoa entra agora, pela mesma regra do login.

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
