-- GamePro Core — 0005: Subscriptions & Billing 1.0 (ver ADR-0010).
-- Stripe é a fonte financeira; o GamePro ID é a fonte de identidade; estas tabelas são o controlador
-- comercial. Nenhum dado de cartão é guardado (só IDs da Stripe). Migration aditiva: não altera tabelas antigas.

-- Aplicações que consomem direitos de acesso.
create table billing_applications (
  app_key text primary key check (app_key ~ '^[a-z0-9][a-z0-9_-]{1,31}$'),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into billing_applications (app_key, name) values
  ('cs2pro', 'CS2 PRO'), ('academy', 'GamePro Academy'), ('community', 'GamePro Community');

-- Cliente Stripe ↔ GamePro ID. Vínculo nunca é automático por e-mail: `pending` exige confirmação.
create table billing_customers (
  id uuid primary key default gen_random_uuid(),
  stripe_customer_id text not null unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  livemode boolean not null,
  user_id uuid references users (id),
  link_status text not null default 'unlinked'
    check (link_status in ('unlinked', 'pending', 'linked', 'conflict')),
  email_normalized text check (email_normalized = lower(email_normalized)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((link_status = 'linked') = (user_id is not null))
);
create index billing_customers_user on billing_customers (user_id) where user_id is not null;
create index billing_customers_email on billing_customers (email_normalized) where email_normalized is not null;

-- Histórico de cada decisão de vínculo (quem, como, quando). Só inserção.
create table billing_customer_links (
  id bigint generated always as identity primary key,
  customer_id uuid not null references billing_customers (id),
  user_id uuid references users (id),
  method text not null check (method in ('checkout', 'import', 'admin', 'auto_created')),
  status text not null check (status in ('pending', 'linked', 'conflict', 'unlinked')),
  actor_user_id uuid references users (id),
  reason text,
  created_at timestamptz not null default now()
);
create index billing_customer_links_customer on billing_customer_links (customer_id, created_at desc);

-- Catálogo espelhado da Stripe. Só preços com checkout_enabled podem ser vendidos pelo Core.
create table billing_products (
  stripe_product_id text primary key check (stripe_product_id ~ '^prod_[A-Za-z0-9]+$'),
  livemode boolean not null,
  name text not null,
  active boolean not null,
  synced_at timestamptz not null default now()
);

create table billing_prices (
  stripe_price_id text primary key check (stripe_price_id ~ '^price_[A-Za-z0-9]+$'),
  stripe_product_id text not null references billing_products (stripe_product_id),
  livemode boolean not null,
  currency char(3) not null check (currency ~ '^[a-z]{3}$'),
  unit_amount bigint check (unit_amount >= 0),
  recurring_interval text check (recurring_interval in ('day', 'week', 'month', 'year')),
  recurring_interval_count int check (recurring_interval_count > 0),
  active boolean not null,
  checkout_enabled boolean not null default false,
  synced_at timestamptz not null default now()
);
create index billing_prices_product on billing_prices (stripe_product_id);

-- Política de acesso: qual produto Stripe concede qual direito em qual aplicação.
create table billing_access_policies (
  id uuid primary key default gen_random_uuid(),
  stripe_product_id text not null check (stripe_product_id ~ '^prod_[A-Za-z0-9]+$'),
  app_key text not null references billing_applications (app_key),
  entitlement_key text not null check (entitlement_key ~ '^[a-z0-9][a-z0-9_.-]{1,63}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (stripe_product_id, app_key, entitlement_key)
);
create index billing_access_policies_app on billing_access_policies (app_key);
-- Decisão do dono (15/12/2026): Passe CS2 PRO (Live) = All Access.
insert into billing_access_policies (stripe_product_id, app_key, entitlement_key) values
  ('prod_MtQPESsspzMqbw', 'cs2pro', 'all_access'),
  ('prod_MtQPESsspzMqbw', 'academy', 'all_access'),
  ('prod_MtQPESsspzMqbw', 'community', 'all_access');

-- Assinaturas: três estados separados (Stripe, financeiro, acesso).
create table billing_subscriptions (
  stripe_subscription_id text primary key check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  customer_id uuid not null references billing_customers (id),
  livemode boolean not null,
  stripe_status text not null check (stripe_status in
    ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  financial_status text not null check (financial_status in
    ('pending', 'trial', 'paid', 'past_due', 'unpaid', 'canceled', 'expired', 'paused')),
  access_status text not null check (access_status in ('none', 'active', 'grace', 'suspended', 'ended')),
  currency char(3) check (currency ~ '^[a-z]{3}$'),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  past_due_since timestamptz,
  grace_until timestamptz,
  -- `created` (unix) do último evento aplicado: eventos mais antigos não sobrescrevem estado novo.
  last_event_created bigint not null,
  origin text not null default 'core' check (origin in ('core', 'legacy_wordpress', 'stripe')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_subscriptions_customer on billing_subscriptions (customer_id);
create index billing_subscriptions_grace on billing_subscriptions (grace_until) where access_status = 'grace';

create table billing_subscription_items (
  stripe_subscription_id text not null references billing_subscriptions (stripe_subscription_id),
  stripe_price_id text not null check (stripe_price_id ~ '^price_[A-Za-z0-9]+$'),
  stripe_product_id text not null check (stripe_product_id ~ '^prod_[A-Za-z0-9]+$'),
  quantity int not null default 1 check (quantity > 0),
  primary key (stripe_subscription_id, stripe_price_id)
);
create index billing_subscription_items_product on billing_subscription_items (stripe_product_id);

create table billing_subscription_history (
  id bigint generated always as identity primary key,
  stripe_subscription_id text not null references billing_subscriptions (stripe_subscription_id),
  from_stripe_status text,
  to_stripe_status text not null,
  from_access_status text,
  to_access_status text not null,
  stripe_event_id text,
  occurred_at timestamptz not null default now()
);
create index billing_subscription_history_sub on billing_subscription_history (stripe_subscription_id, occurred_at desc);

create table billing_invoices (
  stripe_invoice_id text primary key check (stripe_invoice_id ~ '^in_[A-Za-z0-9]+$'),
  customer_id uuid not null references billing_customers (id),
  stripe_subscription_id text,
  livemode boolean not null,
  status text not null,
  currency char(3) not null check (currency ~ '^[a-z]{3}$'),
  amount_due bigint not null,
  amount_paid bigint not null,
  billing_reason text,
  last_event_created bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_invoices_customer on billing_invoices (customer_id);
create index billing_invoices_subscription on billing_invoices (stripe_subscription_id);

create table billing_refunds (
  stripe_refund_id text primary key check (stripe_refund_id ~ '^(re|pyr)_[A-Za-z0-9]+$'),
  stripe_charge_id text,
  livemode boolean not null,
  status text not null,
  currency char(3) not null check (currency ~ '^[a-z]{3}$'),
  amount bigint not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table billing_disputes (
  stripe_dispute_id text primary key check (stripe_dispute_id ~ '^dp_[A-Za-z0-9]+$'),
  stripe_charge_id text,
  livemode boolean not null,
  status text not null,
  currency char(3) not null check (currency ~ '^[a-z]{3}$'),
  amount bigint not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ingestão de webhooks: cada evento uma única vez (stripe_event_id único). Processamento com
-- retentativas e dead-letter (`dead`), reprocessável pelo Admin.
create table stripe_webhook_events (
  id bigint generated always as identity primary key,
  stripe_event_id text not null unique check (stripe_event_id ~ '^evt_[A-Za-z0-9]+$'),
  type text not null,
  livemode boolean not null,
  api_version text,
  event_created bigint not null,
  payload jsonb not null,
  status text not null default 'received'
    check (status in ('received', 'processing', 'processed', 'ignored', 'failed', 'dead')),
  attempts int not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index stripe_webhook_events_due on stripe_webhook_events (next_attempt_at)
  where status in ('received', 'failed');
create index stripe_webhook_events_type on stripe_webhook_events (type, received_at desc);

create table billing_reconciliation_runs (
  id bigint generated always as identity primary key,
  livemode boolean not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  checked int not null default 0,
  drift int not null default 0,
  details jsonb not null default '{}'
);

-- Direitos de acesso com fontes múltiplas (assinatura, concessão manual, importação).
create table entitlement_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id),
  app_key text not null references billing_applications (app_key),
  entitlement_key text not null check (entitlement_key ~ '^[a-z0-9][a-z0-9_.-]{1,63}$'),
  source_type text not null check (source_type in ('subscription', 'manual', 'import')),
  source_id text not null,
  status text not null check (status in ('active', 'grace', 'suspended', 'revoked', 'expired')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_type, source_id, app_key, entitlement_key)
);
create index entitlement_grants_user on entitlement_grants (user_id, app_key);

create table entitlement_history (
  id bigint generated always as identity primary key,
  grant_id uuid not null references entitlement_grants (id),
  from_status text,
  to_status text not null,
  reason text not null,
  occurred_at timestamptz not null default now()
);
create index entitlement_history_grant on entitlement_history (grant_id, occurred_at desc);

-- RBAC administrativo. Revogar = preencher revoked_at (nunca apagar).
create table admin_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id),
  role text not null check (role in
    ('super_admin', 'billing_admin', 'billing_support', 'finance_readonly', 'subscription_manager', 'auditor')),
  granted_by uuid references users (id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references users (id)
);
create unique index admin_role_assignments_active on admin_role_assignments (user_id, role) where revoked_at is null;

alter table billing_applications enable row level security;
alter table billing_customers enable row level security;
alter table billing_customer_links enable row level security;
alter table billing_products enable row level security;
alter table billing_prices enable row level security;
alter table billing_access_policies enable row level security;
alter table billing_subscriptions enable row level security;
alter table billing_subscription_items enable row level security;
alter table billing_subscription_history enable row level security;
alter table billing_invoices enable row level security;
alter table billing_refunds enable row level security;
alter table billing_disputes enable row level security;
alter table stripe_webhook_events enable row level security;
alter table billing_reconciliation_runs enable row level security;
alter table entitlement_grants enable row level security;
alter table entitlement_history enable row level security;
alter table admin_role_assignments enable row level security;
