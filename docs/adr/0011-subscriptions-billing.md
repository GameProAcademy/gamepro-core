# ADR-0011 — GamePro Subscriptions & Billing 1.0

- Status: aceito (implementado; ver docs/subscriptions/)
- Substitui em parte: ADR-0006 (o fluxo de pagamento passa a ser **Stripe Checkout Session** criado pelo backend)

## Decisão

- **Fontes da verdade:** a Stripe para o financeiro, o GamePro ID para a identidade e o módulo Subscriptions do Core
  (tabelas `billing_*` e `entitlement_*`, migration `0005`) como controlador comercial.
- **Três estados separados** por assinatura: `stripe_status`, `financial_status` e `access_status`
  (`src/billing/states.ts`). A identidade nunca é suspensa por cobrança.
- **Carência de 7 dias** em `past_due` (decisão do dono), contada da primeira falha. Depois o acesso vai para
  `suspended`. O job `expireGracePeriods` faz essa virada, porque a Stripe não envia evento nesse momento.
- **Acesso só por evento verificado:** o retorno do Checkout não concede nada. Um direito nasce só de evento de
  webhook com assinatura válida, aplicado a um cliente **vinculado** a um GamePro ID.
- **Vínculo sem tomada de conta:**
  - `client_reference_id` (o GamePro ID que iniciou o checkout) vincula;
  - um e-mail igual ao de uma conta existente deixa o cliente `pending`;
  - outro GamePro ID num cliente já vinculado gera `conflict`, registrado, e o vínculo anterior é mantido.
- **Webhook** (`POST /v1/stripe/webhook`):
  - verifica o HMAC sobre o corpo bruto, com tolerância de 300 s e vários segredos para rotação;
  - recusa eventos do modo errado (`STRIPE_MODE`);
  - grava o evento uma única vez (`stripe_event_id` único) e responde 2xx;
  - o processador aplica cada evento numa transação com savepoint. Falha leva a backoff exponencial e, na 8ª
    tentativa, a `dead` (dead-letter). Um evento mais antigo que o último aplicado não sobrescreve o estado.
- **Entitlements com fontes múltiplas** (`subscription`, `manual`, `import`), com histórico de cada mudança.
  O Passe CS2 PRO (`prod_MtQPESsspzMqbw`) concede `all_access` em `cs2pro`, `academy` e `community` (decisão do
  dono). Os direitos não vão em JWT: os apps consultam `/v1/me/entitlements`.
- **Disputas** (decisão do dono): enquanto a disputa está aberta, os direitos pagos daquela assinatura ficam
  suspensos (`dispute_hold`), e outros produtos do usuário não são afetados. Disputa ganha restaura o acesso;
  perdida fica retida até revisão no Admin, com nota e auditoria.
- **Reembolsos:** nunca automáticos. Exigem papel billing_admin ou super_admin, justificativa e saldo, e ficam
  auditados.
- **Trial:** desligado (0 dias) e configurável no Admin. **Cupons e promo codes:** criados pelo Admin na Stripe.
- **Produtos de teste:** as políticas têm `livemode`. Produto de teste só concede em assinatura de teste; o seed
  de teste é recusado em Live.
- **Migração do WordPress/UAP** (decisão do dono: o Core assume tudo):
  - o Core roda em modo sombra até a importação auditada dos clientes atuais;
  - o webhook do WordPress só é desligado com aprovação explícita.

## Consequências

- A conta de produção precisa de um endpoint de webhook próprio do Core e de uma chave restrita. Isso só será
  criado com aprovação; em teste (staging), primeiro.
- Os detalhes de operação e o plano de produção estão em `docs/subscriptions/`.

## Nota de numeração

Este ADR nasceu como "ADR-0010" e foi renumerado porque o PR #24 publicou em paralelo o ADR-0010 (dono das tabelas
separado da role de runtime). O comentário da migration `0005_billing_entitlements.sql` ainda diz "ADR-0010": a
migration já foi aplicada e não é editada. A colisão das duas migrations `0006_*` foi corrigida pela
`0007_runtime_policies_billing.sql`.

## Atualização (15/12/2026, 17:27 BRT)

Por decisão do dono, a MFA do admin deixou de ser obrigatória. Cada admin pode ativá-la em **Minha
segurança** no Admin. Com a MFA ativa, o Admin exige uma sessão que tenha usado o código. RBAC, token
anti-CSRF, checagem de origem, sessão de no máximo 12 h e auditoria continuam obrigatórios.
