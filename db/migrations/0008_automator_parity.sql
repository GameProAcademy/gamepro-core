-- GamePro Core — 0008: paridade com as receitas do Uncanny Automator (WordPress) e painel do assinante.
-- Aditiva. Ver docs/subscriptions/automator-parity.md.

-- Ciclo do preço gravado no item (o "plan_type" mensal/anual das receitas), sem depender do catálogo local.
alter table billing_subscription_items add column recurring_interval text
  check (recurring_interval is null or recurring_interval in ('day', 'week', 'month', 'year'));

-- Política de acesso pode exigir um ciclo: o conteúdo bônus é só do plano anual (receita "Assinatura Aprovada":
-- quem paga mensal é desmatriculado dos cursos Bonus Content EN/ES/FR/BR/PT).
alter table billing_access_policies add column recurring_interval text
  check (recurring_interval is null or recurring_interval in ('day', 'week', 'month', 'year'));
alter table billing_access_policies drop constraint if exists billing_access_policies_unique;
create unique index billing_access_policies_unique_idx on billing_access_policies
  (stripe_product_id, app_key, entitlement_key, livemode, coalesce(recurring_interval, '*'));
insert into billing_access_policies (stripe_product_id, app_key, entitlement_key, livemode, recurring_interval)
values ('prod_MtQPESsspzMqbw', 'academy', 'bonus_content', true, 'year')
on conflict do nothing;

-- País do cliente (endereço do checkout): define o idioma como nas receitas (BR→pt-BR, PT→pt-PT, FR→fr, ...).
alter table billing_customers add column country char(2) check (country is null or country ~ '^[A-Z]{2}$');

-- Rótulo do mercado na Stripe (nickname do preço, ex.: "Dólar / LATAM") para o seletor de planos.
alter table billing_prices add column nickname text;

-- PDF da fatura para download no painel do assinante.
alter table billing_invoices add column invoice_pdf text check (invoice_pdf is null or invoice_pdf ~ '^https://');

-- Valor e moeda do item (exibição no painel sem depender do catálogo sincronizado) e início real na Stripe.
alter table billing_subscription_items add column unit_amount bigint check (unit_amount is null or unit_amount >= 0);
alter table billing_subscription_items add column currency text check (currency is null or currency ~ '^[a-z]{3}$');
alter table billing_subscriptions add column started_at timestamptz;
