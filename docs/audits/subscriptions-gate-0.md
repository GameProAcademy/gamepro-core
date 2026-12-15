# Gate 0 — auditoria forense para GamePro Subscriptions & Billing 1.0

> 15/12/2026, 11:15–11:25 BRT. Somente leitura em Stripe, Neon, Railway e GitHub. Nada foi criado ou
> alterado na Stripe. Dados pessoais de clientes não foram lidos nem copiados (só contagens e IDs de preço).

## GitHub (`main` `9b98e77`)

| Item                                  | Estado      | Evidência                                                                                              |
| ------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| OIDC, PKCE, refresh, sessões          | PASS        | `apps/core/src/oidc/*`; smokes 14/14 (staging e produção)                                              |
| MFA por e-mail, autologin             | PASS        | `apps/core/src/identity/mfa.ts`, `interaction/routes.ts`; 24/24                                        |
| E-mails transacionais (7 modelos × 5) | PASS        | `apps/core/src/mail/*`; Hostinger SMTP ativo em staging e produção                                     |
| Auditoria (`audit_logs`)              | PARTIAL     | `apps/core/src/lib/audit.ts`; append-only por convenção, sem trigger que impeça UPDATE/DELETE          |
| Stripe / billing / entitlements       | NOT STARTED | nenhum código; só a proposta `docs/adr/0006-payments-approach.md` (Payment Element, a ser substituída) |
| RBAC / painel administrativo          | NOT STARTED | nenhuma tabela de papéis, nenhuma rota `/admin`                                                        |
| API `/v1`                             | NOT STARTED | nenhuma rota `/v1`                                                                                     |

## Railway / Neon

| Item             | Estado  | Evidência                                                                                                 |
| ---------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| Produção         | PASS    | `core-production`, deploy `29000470`, commit fixado `5821439`, `hub.gamepro.gg` com TLS válido            |
| Deploy aprovado  | PASS    | produção fixada por `commitSha` (`docs/runbooks/production-release.md`)                                   |
| Variáveis Stripe | BLOCKED | nenhuma `STRIPE_*` em staging nem em produção                                                             |
| Neon             | PASS    | `gamepro-core-production`, migrations 0001–0004, RLS em 11 tabelas (`docs/security/rls-and-isolation.md`) |

## Stripe (conexão do Claude)

| Item                    | Estado         | Evidência                                                                                                                                                                                                         |
| ----------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conta                   | PASS           | `acct_1J3sDcH3Z2Dy2a3Y` "GamePro", Standard, BR, moeda padrão BRL, `charges_enabled`, `payouts_enabled`                                                                                                           |
| Métodos                 | PASS           | capabilities `card_payments` e `boleto_payments` ativas                                                                                                                                                           |
| Modo de teste           | BLOCKED        | a conexão só expõe `livemode: true`; leitura com `livemode: false` → "No account found"                                                                                                                           |
| Produtos                | PASS           | `prod_MtQPESsspzMqbw` "Passe CS2 PRO" (ativo); `prod_UJ58wG1LoOcHNm` "Subscription Payment Form" (inativo); `prod_MtSyqUcIdFOAIw` uniforme (avulso)                                                               |
| Prices do Passe CS2 PRO | PASS           | mensal/anual em BRL (1990/19990), EUR (1490/14990), USD EUA (1790/17990), USD LATAM (399/3990), GBP (1290/12990), AUD (2490/24990), MXN (11900/119900); 1 price BRL inativo                                       |
| Assinaturas             | PASS (leitura) | 1ª página (100, `has_more`): 9 `active` (6 mensal BRL, 3 anual BRL), 63 `unpaid`, 15 `incomplete_expired`, 13 `canceled`; nenhuma com `metadata`                                                                  |
| Webhooks                | PASS (leitura) | `we_1TN9KAH3Z2Dy2a3YU8N8m01M` **ativo** → `https://hub.gamepro.academy/wp-json/uap/v2/stripe` (WordPress/UAP, API 2020-08-27); `we_1Rm69lH3Z2Dy2a3YttpZitnM` desativado → `gamepro.academy/wp-json/uap/v2/stripe` |
| Customer Portal         | [AUSENTE]      | não consultado nesta etapa                                                                                                                                                                                        |
| Chaves para o app       | BLOCKED        | o Core precisa de chave própria (restrita) e do segredo do webhook; a conexão do Claude não é chave do app                                                                                                        |

## Riscos encontrados

1. **Sistema em operação:** o WordPress da Academy (`hub.gamepro.academy`, plugin UAP) recebe hoje todos os
   eventos Live. Um segundo consumidor (Core) reagindo aos mesmos eventos poderia conceder acesso em dobro,
   mandar e-mails em dobro ou divergir de estado. As assinaturas atuais não têm `metadata` que identifique
   usuário ou aplicativo.
2. **Sem modo de teste:** validar Checkout, webhooks e ciclo de vida exige Test Mode (ou sandbox). Testar em
   Live criaria cobranças reais.
3. **`unpaid` alto (63):** a política atual de inadimplência da conta deixa assinaturas em `unpaid`; isso é
   decisão comercial, não técnica.

## O que não depende de decisão (pode avançar)

Modelo de dados (migrations), entitlements com fontes múltiplas, RBAC + MFA de admin, ingestão de webhook com
verificação de assinatura e idempotência, mapa de estados, templates de e-mail e testes com fixtures assinadas
localmente (sem chamar a Stripe).

## Decisões do dono (15/12/2026)

| Tema                                  | Decisão                                                     | Consequência técnica                                                                                                                                                                                                                                        |
| ------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convivência com WordPress/UAP         | **Core assume tudo e migra as assinaturas atuais**          | Vínculo cliente Stripe ↔ GamePro ID por importação auditada; o webhook do WordPress (`we_1TN9KAH3Z2Dy2a3YU8N8m01M`) só é desligado no fim, com aprovação explícita. Até lá, o Core roda em modo sombra (registra e calcula, não envia e-mails de cobrança). |
| Test Mode                             | **O dono reconectou a Stripe em modo de teste (11:18 BRT)** | **PASS** — a conexão agora expõe `acct_1J3sDcH3Z2Dy2a3Y` com `livemode: false`. Nenhuma chamada Live de escrita.                                                                                                                                            |
| Passe CS2 PRO (`prod_MtQPESsspzMqbw`) | **All Access**                                              | Política de acesso: produto → `cs2pro`, `academy`, `community` (entitlement `all_access`).                                                                                                                                                                  |
| Carência em `past_due`                | **7 dias**                                                  | Acesso mantido por 7 dias após a primeira falha; depois `suspended` (identidade nunca é suspensa).                                                                                                                                                          |

Itens ainda sem decisão (não inventar): trial, política de reembolso, preço/moedas novos, cupons.

## Stripe Test Mode (leitura, 15/12/2026 11:2x BRT)

- Produtos: `prod_UIocMjISFJd6k3` "GamePro - Mensal" (USD 1490/mês, `price_1TKCz2H3Z2Dy2a3YdZGUnwlX`) e
  `prod_UJ8H1bUUARHMIW` "GamePro Anual" (USD 17990/ano, `price_1TKW1DH3Z2Dy2a3YxLDcsAnm`). **Não espelham** o
  catálogo Live (Passe CS2 PRO, 7 moedas). [AUSENTE] decisão sobre espelhar o Live no teste.
- Assinaturas: nenhuma.
- Webhooks: `we_1TKUcPH3Z2Dy2a3YPC4tzUWB` → `hub.gamepro.academy/wp-json/uap/v2/stripe-test`, **desativado**.
- Próximo passo técnico: chave restrita de teste e endpoint de webhook de teste apontando para o staging do Core.
