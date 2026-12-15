-- GamePro Core — 0006: operação completa de billing (ver ADR-0010 e docs/subscriptions/).
-- Aditiva: novas colunas com padrão, novas tabelas, constraints ampliadas. Nada é apagado.

-- Políticas de acesso por modo: produto de teste só concede em assinatura de teste (e vice-versa).
-- As políticas existentes (Passe CS2 PRO Live) são Live.
alter table billing_access_policies add column livemode boolean not null default true;
do $$
declare c text;
begin
  -- O nome gerado da unique da 0005 é truncado pelo Postgres; localiza pela definição.
  select conname into c from pg_constraint
   where conrelid = 'public.billing_access_policies'::regclass and contype = 'u';
  execute format('alter table billing_access_policies drop constraint %I', c);
end
$$;
alter table billing_access_policies
  add constraint billing_access_policies_unique unique (stripe_product_id, app_key, entitlement_key, livemode);

-- Disputas: a assinatura afetada fica em retenção (acesso pago suspenso) enquanto a disputa estiver aberta.
alter table billing_subscriptions add column dispute_hold boolean not null default false;
alter table billing_subscriptions add column trial_end timestamptz;
alter table billing_subscriptions add column imported_at timestamptz;

-- Fatura ↔ cobrança (para achar a assinatura de uma disputa ou reembolso) e link hospedado da Stripe.
alter table billing_invoices add column stripe_charge_id text;
alter table billing_invoices add column stripe_payment_intent_id text;
alter table billing_invoices add column hosted_invoice_url text check (hosted_invoice_url is null or hosted_invoice_url ~ '^https://');
alter table billing_invoices add column period_end timestamptz;
create index billing_invoices_charge on billing_invoices (stripe_charge_id) where stripe_charge_id is not null;
create index billing_invoices_pi on billing_invoices (stripe_payment_intent_id) where stripe_payment_intent_id is not null;

alter table billing_disputes add column stripe_payment_intent_id text;
alter table billing_disputes add column stripe_subscription_id text;
alter table billing_disputes add column reviewed_by uuid references users (id);
alter table billing_disputes add column reviewed_at timestamptz;
alter table billing_disputes add column review_note text;

-- Reembolsos: sempre por ação administrativa com justificativa (ver billing_refund_requests).
alter table billing_refunds add column stripe_subscription_id text;
create table billing_refund_requests (
  id uuid primary key default gen_random_uuid(),
  stripe_invoice_id text not null references billing_invoices (stripe_invoice_id),
  amount bigint not null check (amount > 0),
  currency char(3) not null check (currency ~ '^[a-z]{3}$'),
  justification text not null check (char_length(justification) between 10 and 1000),
  requested_by uuid not null references users (id),
  status text not null default 'submitted' check (status in ('submitted', 'succeeded', 'failed')),
  stripe_refund_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_refund_requests_invoice on billing_refund_requests (stripe_invoice_id);

-- Cupons e promo codes (criados na Stripe pelo Admin; espelhados aqui para listagem e auditoria).
create table billing_coupons (
  stripe_coupon_id text primary key,
  livemode boolean not null,
  name text,
  percent_off numeric(5, 2) check (percent_off is null or (percent_off > 0 and percent_off <= 100)),
  amount_off bigint check (amount_off is null or amount_off > 0),
  currency char(3) check (currency is null or currency ~ '^[a-z]{3}$'),
  duration text not null check (duration in ('once', 'repeating', 'forever')),
  duration_in_months int check (duration_in_months is null or duration_in_months > 0),
  max_redemptions int check (max_redemptions is null or max_redemptions > 0),
  redeem_by timestamptz,
  valid boolean not null default true,
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  check ((percent_off is null) <> (amount_off is null)),
  check ((amount_off is null) = (currency is null)),
  check ((duration = 'repeating') = (duration_in_months is not null))
);

create table billing_promotion_codes (
  stripe_promotion_code_id text primary key check (stripe_promotion_code_id ~ '^promo_[A-Za-z0-9]+$'),
  stripe_coupon_id text not null references billing_coupons (stripe_coupon_id),
  livemode boolean not null,
  code text not null check (code ~ '^[A-Za-z0-9_-]{3,40}$'),
  active boolean not null default true,
  max_redemptions int check (max_redemptions is null or max_redemptions > 0),
  expires_at timestamptz,
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_promotion_codes_coupon on billing_promotion_codes (stripe_coupon_id);

-- Configurações comerciais editáveis no Admin (ex.: trial desativado = 0 dias).
create table billing_settings (
  key text primary key check (key in ('trial_days', 'checkout_open')),
  value jsonb not null,
  updated_by uuid references users (id),
  updated_at timestamptz not null default now()
);
insert into billing_settings (key, value) values ('trial_days', '0'), ('checkout_open', 'true');

-- Importação dos assinantes legados (WordPress/UAP): cada simulação e execução fica registrada.
create table billing_migration_runs (
  id bigint generated always as identity primary key,
  livemode boolean not null,
  mode text not null check (mode in ('simulation', 'import')),
  started_by uuid references users (id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  summary jsonb not null default '{}',
  rows jsonb not null default '[]'
);

-- Token de reivindicação de assinatura (cliente pago cujo e-mail já tem GamePro ID).
alter table one_time_tokens drop constraint one_time_tokens_purpose_check;
alter table one_time_tokens
  add constraint one_time_tokens_purpose_check
  check (purpose in ('email_verify', 'password_reset', 'login_link', 'billing_claim'));
alter table one_time_tokens drop constraint one_time_tokens_login_link_context;
alter table one_time_tokens
  add constraint one_time_tokens_context_required
  check ((purpose in ('login_link', 'billing_claim')) = (context is not null));

alter table billing_refund_requests enable row level security;
alter table billing_coupons enable row level security;
alter table billing_promotion_codes enable row level security;
alter table billing_settings enable row level security;
alter table billing_migration_runs enable row level security;

-- E-mails de uma vez só por assinatura/reembolso (evita duplicar em reentregas de eventos).
alter table billing_subscriptions add column notified jsonb not null default '{}';
alter table billing_refunds add column notified_at timestamptz;
