# Paridade com as receitas do Uncanny Automator (WordPress)

> Desde 01/01/2027 não existe mais conteúdo bônus do anual (decisão do dono, migration 0033). As menções abaixo são históricas.

Fonte: os 4 JSON exportados pelo dono em 16/12/2026. Os IDs entre colchetes são das receitas e ações.
Testes de paridade: `apps/core/test/automator-parity.test.ts`. Migration: `db/migrations/0008_automator_parity.sql`.

## 1. Fatos extraídos das receitas

### R1 — "[Stripe] Assinatura Aprovada → Criar Usuário + Define Mensal/Anual + Liberar Cursos + Definir Idioma e Email"

- **Gatilho:** `SUB_PAID` [21516], qualquer preço, integração "Stripe" (a única das 4 que não está em "Test mode").
- **Usuário:** `newUser` com e-mail = username = `CUSTOMER_EMAIL`, nome = `CUSTOMER_NAME`, **senha fixa
  `gamepro123`**, papel `subscriber`, sem login automático. Se o e-mail já existe, usa o usuário existente
  (`select-existing-user`).
- **Ações**, na ordem `menu_order`:

  | Ordem  | Ação                                         | Condição          | Efeito                                                                    |
  | ------ | -------------------------------------------- | ----------------- | ------------------------------------------------------------------------- |
  | 10     | [21517]                                      | sempre            | matricula em todos os cursos Tutor (`-1`)                                 |
  | 20     | [21518]                                      | sempre            | `plan_type=yearly`                                                        |
  | 30     | [21519]                                      | intervalo `month` | `plan_type=monthly`                                                       |
  | 40–80  | [21520–21524]                                | intervalo `month` | desmatricula dos cursos 19276, 19280, 19279, 19282, 19281 (Bonus Content) |
  | 90–200 | e-mail de boas-vindas + `preferred_language` | por país          | ver tabela abaixo                                                         |
  | 210    | [21525]                                      | sempre            | metas `product`, `country` e `subscription_status=active`                 |

- **Idioma por país:**

  | País               | Idioma       | Observação         |
  | ------------------ | ------------ | ------------------ |
  | BR                 | br           |                    |
  | PT                 | pt           |                    |
  | FR                 | fr           |                    |
  | ES, MX, AR, CL, UY | es           |                    |
  | US, UK, AU, NZ, GB | en           |                    |
  | qualquer outro     | e-mail em en | sem meta de idioma |

- **E-mails:** remetente `hub@gamepro.academy`. O corpo informa a senha `gamepro123` em texto e aponta para
  `hub.gamepro.academy`.

### R2 — "Stripe – Pagamento confirmado"

- **Gatilho:** `SUB_PAID` [26797] em "Test mode". Usuário existente por e-mail; se não existir, `do-nothing`.
- **Ação:** `subscription_status=active`.

### R3 — "Stripe - Pagamento Falhou (Grace Period)"

- **Gatilho:** `SUB_PAYMENT_FAILED` [26785] em "Test mode". Usuário existente.
- **Ações:**
  - D0: e-mail "Encontramos um Problema ⚠️" [26787], com o link fixo do portal
    `billing.stripe.com/p/login/…`;
  - D0: `subscription_status=overdue` [26790].
- **Condicionadas a `subscription_status` ainda ser `overdue`:**
  - D3: e-mail "Vai Abandonar sua Carreira de ProPlayer? 🎮" [26788];
  - D4: e-mail "Sua Inscrição Foi Pausada ⛔" [26789];
  - D5: `subscription_status=deleted` [26793];
  - D6: desmatricula de todos os cursos [26792].

### R4 — "Stripe – Assinatura Cancelada"

- **Gatilho:** `SUB_CANCELLED` [26807] em "Test mode". Usuário existente.
- **Ações:**
  - `subscription_status=canceled` [26806];
  - e-mail "Sua assinatura foi cancelada ❌" [26808]. O texto diz que o acesso continua até o fim do período
    atual.
- **Mensal:** 30 min depois, desmatricula todos os cursos e grava `deleted` [26809, 26813].
- **Anual:** 360 dias depois, desmatricula e grava `deleted` [26811, 26812].

## 2. Equivalência no Core

| WordPress                                             | Core                                                                                                                                                                                          | Onde                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Cria usuário no `SUB_PAID`                            | GamePro ID criado só após o webhook verificado de checkout concluído; e-mail existente nunca é vinculado sozinho (link de reivindicação)                                                      | `processor.ts` `applyCheckout`  |
| Senha `gamepro123` no e-mail                          | **Não replicado.** O e-mail leva um link de uso único (72 h) para criar a senha (regra "não usar credenciais fixas")                                                                          | `billing_account_created`       |
| Matrícula em todos os cursos                          | Direito `academy:all_access` (mais `cs2pro` e `community`, decisão All Access)                                                                                                                | `billing_access_policies`       |
| Desmatricula os bônus se mensal                       | Direito próprio `academy:bonus_content`, concedido **só** por item com ciclo `year`. Trocar de ciclo revoga ou concede, com histórico                                                         | 0008, `entitlements.ts`         |
| `plan_type` monthly/yearly                            | `billing_subscription_items.recurring_interval`; `plan_type` em `GET /v1/me/subscriptions`                                                                                                    | `routes.ts`                     |
| `preferred_language` por país                         | Conta nova recebe o idioma pela mesma tabela (`country-locale.ts`); sem país, vale o idioma do checkout. O país fica em `billing_customers.country`. Conta existente não tem o idioma trocado | `applyCheckout`, `migration.ts` |
| `subscription_status` active/overdue/canceled/deleted | `legacy_status` em `GET /v1/me/subscriptions`: `grace`→overdue, ativa com cancelamento agendado→canceled, `suspended`/`ended`→deleted                                                         | `routes.ts`                     |
| D0 e-mail de falha                                    | `billing_payment_failed` (já existia)                                                                                                                                                         | `applySubscription`             |
| D3 e-mail                                             | `billing_payment_reminder` (novo, 5 idiomas, mesmo tom da receita)                                                                                                                            | `sendGraceReminders`            |
| D4 "pausada"                                          | `billing_access_final_notice` na véspera do fim da carência (novo)                                                                                                                            | `sendGraceReminders`            |
| D5/D6 remove acesso                                   | Fim da carência (7 dias, decisão do dono) → `suspended` + `billing_access_suspended`                                                                                                          | `expireGracePeriods`            |
| "se ainda overdue"                                    | Os avisos só saem para quem segue em `grace`. Quem pagou sai da régua; avisos são únicos por episódio                                                                                         | `sendGraceReminders`            |
| Cancelamento: e-mail + acesso até o fim               | Ao agendar (portal ou API): `billing_cancellation_scheduled` com a data; acesso mantido até `current_period_end`; no fim: `billing_subscription_canceled` e direitos expirados                | `applySubscription`             |
| Link fixo do portal no e-mail                         | Botão leva a `/account/subscription`, que abre sessões do Customer Portal por cliente e por ação (deep links)                                                                                 | `checkout.ts` `createPortal`    |

## 3. Divergências intencionais

As divergências seguem decisões do dono ou regras de segurança. Cada uma pode ser revista.

1. **Senha padrão.** O Core não usa `gamepro123`. Uma senha igual para todos permite entrar na conta de
   qualquer assinante cujo e-mail se conheça.
2. **Carência de 7 dias em vez de 5–6.** Segue a decisão do dono de 15/12. Basta mudar `BILLING_GRACE_DAYS`:
   o lembrete continua no D3 e o último aviso na véspera.
3. **Anual cancelado: acesso até o fim do período pago, não 360 dias depois do cancelamento.** No WordPress,
   `SUB_CANCELLED` (`customer.subscription.deleted`) dispara quando a assinatura termina. Somar 360 dias a
   partir daí dá quase um ano grátis a quem cancelou no fim do período, o que contradiz o próprio e-mail ("até
   o fim do seu período atual"). **Hipótese:** o atraso tentava cobrir cancelamentos imediatos de anuais. No
   Core, um cancelamento imediato só ocorre por ação do Admin ou da Stripe, e o reembolso é sempre manual e
   auditado.
4. **Mensal cancelado: 30 min no WP, fim do período no Core.** Pelo mesmo motivo do item 3, o resultado é
   igual quando o cancelamento ocorre no fim do período.
5. **Todos os países de língua espanhola recebem `es`** (decisão do dono, 16/12/2026). A receita só listava
   ES, MX, AR, CL e UY. Agora também entram BO, CO, CR, CU, DO, EC, GQ, GT, HN, NI, PA, PE, PR, PY, SV e VE.
   Os demais países continuam em `en`.

## 4. Painel do assinante (`/account/subscription`)

Pesquisa: documentação da Stripe (Customer Portal, deep links e configuração) e guias de UX de páginas de
cobrança SaaS. O consenso dessas fontes é que a página responda quatro perguntas:

- qual é o plano;
- quanto custa;
- quando é a próxima cobrança;
- como mudar ou cancelar.

As faturas ficam a um clique, e o caminho para corrigir uma falha de pagamento precisa estar óbvio.

| Recurso                                                       | Implementação                                                                                                                                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Situação com selo                                             | Ativa, Cancelamento agendado, Pagamento pendente (carência), Suspensa, Encerrada, Em disputa                                                    |
| Ciclo, valor, próxima cobrança, assinante desde, carência até | Dados locais, vindos do webhook                                                                                                                 |
| Pagar fatura em aberto                                        | Link `hosted_invoice_url` da fatura `open` (só quando inadimplente)                                                                             |
| Atualizar forma de pagamento                                  | Portal com flow `payment_method_update`                                                                                                         |
| Trocar plano (mensal ↔ anual)                                 | Portal com flow `subscription_update`. Se a configuração do portal não permitir, abre a página inicial do portal                                |
| Cancelar                                                      | Portal com flow `subscription_cancel`. A Stripe pode coletar o motivo, e o cancelamento vale no fim do período                                  |
| Reativar                                                      | `POST /account/subscription/reactivate` → Stripe `cancel_at_period_end=false`. Exige dono, `same-origin` e cancelamento agendado; fica auditado |
| Faturas                                                       | Data, valor, situação traduzida, "Ver fatura" e PDF                                                                                             |
| Acessos                                                       | Lista os apps e os direitos, incluindo "Conteúdo bônus (plano anual)"                                                                           |
| Assinar de novo                                               | Lista de planos com rótulo do mercado e economia do anual (mesmo mercado e moeda)                                                               |
| Perguntas frequentes                                          | Cancelamento, falha de pagamento, troca de plano, segurança do cartão                                                                           |

Fica fora do escopo: bandeira e últimos dígitos do cartão. Exibi-los exige a permissão de leitura de
PaymentMethods na chave restrita, que não foi concedida; o cartão aparece no portal da Stripe.

## 5. Contrato para a GamePro Academy (outro projeto)

O Core não toca no banco nem no WordPress da Academy. A Academy deve ler `GET /v1/apps/academy/entitlements`:

- `all_access` libera os cursos regulares;
- `bonus_content` libera os cursos Bonus Content (IDs Tutor 19276, 19280, 19279, 19282 e 19281).

Sem nenhum direito vigente, o acesso é removido.
