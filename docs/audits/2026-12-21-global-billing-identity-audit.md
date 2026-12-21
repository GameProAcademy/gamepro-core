# Auditoria forense — Missão Master "GamePro Global Billing & Identity" (Fase 0)

Data: 2026-12-21 (08:52 UTC). Somente leitura: nenhuma alteração em Stripe, Neon, Supabase ou Railway nesta fase.
Fontes: API Stripe Live (`acct_1J3sDcH3Z2Dy2a3Y`), Neon produção `steep-sound-93144951`, Supabase da Academy
`yojkjzrcjmhrzqsfpkwp`, Railway projeto `bf5b4a88…`, repositórios `gamepro-core`, `gamepro-academy`, `cs2-pro-hub`.
Dados pessoais não aparecem aqui: o cruzamento de e-mails foi feito por hash SHA-256, só com contagens.

Legenda: **FATO** = verificado nesta data com a evidência citada; **HIPÓTESE** = inferência a confirmar;
**SEM EVIDÊNCIA** = não foi possível verificar.

## 1. Infraestrutura

| Item                   | Estado                                                                                                      | Evidência                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Railway "GamePro Core" | FATO: ambientes `production` e `staging`; serviços `core-production`, `core` (staging) e `stripe-key-check` | `list-services`                                |
| Produção               | FATO: `core-production` fixado em `aae189c` (#76), deploy `d9214c1f` SUCCESS 08:49 UTC                      | `list-deployments`                             |
| Staging                | FATO: `core` segue `main`, deploy `053e056e` SUCCESS em `aae189c`                                           | `list-deployments`                             |
| Neon produção          | FATO: migrations 0001–0022 aplicadas; todas as tabelas de billing com RLS                                   | `schema_migrations`, `pg_class.relrowsecurity` |
| Neon staging           | FATO (checkpoint): projeto `dawn-tooth-48165279`                                                            | `docs/CONTINUITY_CHECKPOINT.md`                |
| Snapshots Neon         | FATO: limite do plano Free atingido; snapshot novo falha                                                    | sessões anteriores                             |

## 2. Stripe Live

### 2.1 Catálogo do Passe (`prod_MtQPESsspzMqbw`, "Passe CS2 PRO")

FATO: 15 preços, 14 ativos (7 mercados × mensal/anual), todos `tax_behavior=unspecified`, sem `lookup_key`.

| Mercado (nickname)     | Mensal                           | Anual                              |
| ---------------------- | -------------------------------- | ---------------------------------- |
| Real / Brasil          | BRL 19,90 `price_1M9eqDH3…`      | BRL 199,90 `price_1M9daFH3…`       |
| Euro / Europa          | EUR 14,90 `price_1M9daeH3…`      | EUR 149,90 `price_1M9dawH3…`       |
| Libras / Reino Unido   | GBP 12,90 `price_1T4cWJH3…`      | GBP 129,90 `price_1T4cXsH3…`       |
| Dólar / Estados Unidos | USD 17,90 `price_1T4c8LH3…`      | USD 179,90 `price_1T4c8LH3…BFnV`   |
| Dólar / LATAM          | USD 3,99 `price_1T4dv4H3…`       | USD 39,90 `price_1T4dwBH3…`        |
| Peso / México          | MXN 119,00 `price_1T4dWmH3…TcCy` | MXN 1.199,00 `price_1T4dWmH3…Ph2u` |
| Dólar / Austrália      | AUD 24,90 `price_1T4cqjH3…neDp`  | AUD 249,90 `price_1T4cqjH3…3rqj`   |

Inativo: BRL 19,90 mensal `price_1M9dZQH3…` (sem nickname).

FATO: o espelho do Core (`billing_prices`) tem 18 linhas, incluindo preços de outros produtos (camisa, um
produto antigo inativo, USD 10/100 de outro produto). **Nenhum preço está com `checkout_enabled=true`**, então
o Core não vende nada hoje, embora `billing_settings.checkout_open=true`.

FATO: há **dois preços USD por intervalo** (EUA e LATAM). A escolha regional precisa de regra explícita por
país; não pode ser só pela moeda.

### 2.2 Webhooks

| Endpoint                                                               | Estado   | Observação                                                                                                                     |
| ---------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `we_1UnAH2…` → `https://id.gamepro.gg/v1/stripe/webhook` (Core)        | enabled  | 24 eventos. Faltam `checkout.session.async_payment_failed`, `customer.created`, `customer.updated` (pedidos pela missão §10.2) |
| `we_1TN9KA…` → `hub.gamepro.academy/wp-json/uap/v2/stripe` (WordPress) | enabled  | sistema antigo; **não tocar** sem aprovação                                                                                    |
| `we_1Rm69l…` → `gamepro.academy/wp-json/uap/v2/stripe`                 | disabled | antigo                                                                                                                         |

FATO: o Core recebeu 36 eventos Live desde 16/12, todos `processed` (`invoice.created`, `invoice.upcoming`,
`customer.subscription.updated`, `invoice.payment_failed`). Nenhum em dead-letter.

### 2.3 Assinaturas e clientes

FATO (Stripe Live, paginado até o fim): **107 assinaturas**, 107 Customers distintos com assinatura, 178
Customers no total (165 e-mails distintos).

| Status Stripe      | Stripe | Espelho Core (`billing_subscriptions`) | Acesso no Core |
| ------------------ | ------ | -------------------------------------- | -------------- |
| active             | 8      | 8 (`paid`)                             | `active`       |
| past_due           | 1      | 1                                      | `grace`        |
| unpaid             | 69     | 69                                     | `suspended`    |
| canceled           | 14     | 14                                     | `ended`        |
| incomplete_expired | 15     | 15                                     | `ended`        |

Itens: BRL mensal 96, BRL anual 4, EUR mensal 7. 14 assinaturas canceladas com motivo `cancellation_requested`;
há comentários de clientes reclamando de não terem recebido acesso (Stripe `cancellation_details.comment`).

FATO: o espelho bate com a Stripe por status. Reconciliação rodou 13 vezes.

### 2.4 Vínculo com o GamePro ID

- FATO: `billing_customers` = 107, **todos `unlinked`**; `billing_customer_links` vazio; o espelho não guarda e-mail
  (`email_normalized` nulo nas 107 linhas).
- FATO: `entitlement_grants` = **0 linhas**. Nenhum assinante pagante tem direito registrado no Core.
- FATO (hash): dos 7 e-mails distintos das 8 assinaturas `active`, **2 já têm GamePro ID**; o e-mail da assinatura
  `past_due` não tem. São candidatos a reivindicação, não a vínculo automático.
- FATO: **possível cobrança em dobro**: um mesmo e-mail tem dois Customers (`cus_V0AbeJ5fkqHBXY`,
  `cus_V0AW5X0ZIx3T7B`) com duas assinaturas ativas BRL mensal (`sub_1U0AFwH3…`, `sub_1U0ABwH3…`) criadas com
  minutos de diferença. Decisão comercial (reembolso/cancelamento) é do dono.

## 3. Modelo do Core (o que já existe)

FATO (código em `apps/core/src/billing/`, 6.334 linhas; testes `billing.test.ts`, `billing-full.test.ts`):

- Webhook com assinatura, raw body, `livemode` conferido, idempotência por `stripe_event_id`, processador com
  savepoint, ordem por `last_event_created`, dead-letter e reprocessamento (`processor.ts`, `routes.ts`).
- Estados separados `stripe_status` / `financial_status` / `access_status`, carência de 7 dias (`states.ts`).
- Checkout **hospedado** (`mode: subscription`), lista fechada de preços, `locale` da Stripe pelo idioma,
  idempotência de 10 min, promo codes (`checkout.ts`).
- Customer Portal, reconciliação manual + a cada 6 h, cupons, reembolso com justificativa, disputas que
  seguram só a assinatura afetada, métricas, relatórios CSV, migração do WordPress com simulação.
- Admin em `/account/admin/billing/*`: clientes, assinaturas, catálogo (sincronizar, liberar preço, políticas),
  cupons, finanças, disputas, direitos, eventos, reconciliação, migração, relatórios, configurações, funções.
- Registro de plataformas: `billing_applications` (`academy`, `cs2pro` enabled; `community`, `lobby` reserved).
- Políticas de acesso: `billing_access_policies` por **produto Stripe** + app (+ intervalo):
  Passe → `cs2pro`, `academy`, `community` (`all_access`) e `academy:bonus_content` só no anual.
- 22 modelos de e-mail × 5 idiomas, incluindo `billing_account_created` (link de senha, 72 h).

## 4. Lacunas frente à missão

| #   | Lacuna                                                                                                                                                                                                                                        | Gravidade | Evidência                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------- |
| G1  | **Nenhuma plataforma consome os direitos do Core.** Academy em `access_mode=open` (todos acessam); Insights sem paywall. A consulta `GET /v1/apps/:appId/entitlements` (Basic com o client da plataforma) existe no Core, mas ninguém a chama | crítica   | `grep` nos 3 repositórios; Supabase Academy `app_settings` |
| G2  | Não há catálogo interno de planos: o "plano" é o produto Stripe. Falta `gamepro_plans` (ID imutável, slug, nome, status, preços vinculados, plataformas, histórico)                                                                           | alta      | esquema Neon §3                                            |
| G3  | Mudança de benefícios de plano não recalcula os direitos dos assinantes nem gera histórico de plano                                                                                                                                           | alta      | `catalog/policies` só grava a política                     |
| G4  | Sem propagação de mudança de direito para as plataformas (`product_events` só tem eventos de conta)                                                                                                                                           | alta      | `platform-accounts.ts`                                     |
| G5  | Seleção regional: dois preços USD; regra país→mercado precisa ficar explícita e testada no servidor                                                                                                                                           | média     | §2.1                                                       |
| G6  | Onboarding: e-mail pós-pagamento usa link de senha de 72 h; a missão pede link mágico de uso único e curto + opção de senha                                                                                                                   | média     | `docs/subscriptions/emails.md`                             |
| G7  | Webhook Live sem `checkout.session.async_payment_failed`, `customer.created`, `customer.updated`                                                                                                                                              | baixa     | §2.2                                                       |
| G8  | Espelho de clientes sem e-mail/país: a simulação de migração Live não consegue classificar "com conta"/"sem conta"                                                                                                                            | média     | §2.4                                                       |
| G9  | Catálogo do espelho mistura produtos que não são planos (camisa)                                                                                                                                                                              | baixa     | §2.1                                                       |
| G10 | Textos novos ainda dizem "Passe CS2 PRO" (nome do produto na Stripe)                                                                                                                                                                          | baixa     | Stripe `product.name`                                      |

## 5. Decisões que dependem do dono (não executar sem aprovação)

1. Liberar preços para venda (`checkout_enabled`) no Live e abrir a venda pelo Core.
2. Ligar a exigência de direito na Academy (sair de `open`) e no Insights: tira acesso de quem não paga.
3. Importação Live dos assinantes e envio de qualquer e-mail a eles.
4. A possível cobrança em dobro (§2.4).
5. As 69 assinaturas `unpaid` (continuam suspensas; cancelar é ação comercial na Stripe).
6. Desligar o webhook do WordPress.
7. Adicionar eventos ao webhook Live (G7): altera configuração Live, reversível.
