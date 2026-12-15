# ADR-0006 — GamePro Payments com Stripe Billing + Payment Element (proposta)

- Status: substituído em parte pelo ADR-0010 (Checkout Session hospedado em vez de Payment Element)

- Stripe é a fonte da verdade financeira; o Core não cobra por conta própria.
- Checkout próprio: backend cria Customer + Subscription com `payment_behavior=default_incomplete` e
  devolve o `client_secret` do PaymentIntent/SetupIntent; o front usa **Payment Element** (3DS incluso).
  Nada de dados de cartão no banco GamePro.
- A página de sucesso **não** libera acesso: entitlements só mudam a partir de eventos de webhook verificados
  e reconciliação com a API da Stripe.
- Webhooks: endpoint grava o evento bruto (assinatura verificada, `event.id` único) e responde 2xx; um
  processador separado aplica efeitos com idempotência, reconsulta o objeto na Stripe (resistência a fora
  de ordem), retentativas com backoff, dead-letter e reprocessamento pelo Admin; reconciliação periódica.
- Dunning: Smart Retries da Stripe + política GamePro configurável (avisos e suspensão de benefícios), sem
  nunca contradizer o estado da Stripe e sem suspender a identidade.
- Fontes: https://docs.stripe.com/billing , https://docs.stripe.com/payments/payment-element ,
  https://docs.stripe.com/webhooks
