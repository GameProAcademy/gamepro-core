-- GamePro Core — 0028: revisões de cobrança, revisão de acesso legado e exclusões da migração (21/12/2026).
-- Aditiva. Missão 3.0 (decisões do dono):
--  - `billing_migration_exclusions`: assinatura Stripe que o dono decidiu ignorar na migração. O Core não cria
--    conta, não vincula, não concede e não envia e-mail por ela; nunca altera nada na Stripe.
--  - `billing_review_items`: fila de revisão do Admin (duplicidades, disputas perdidas, vínculos pendentes,
--    sincronização, webhooks com falha). Detectar nunca cancela nem reembolsa.
--  - `billing_access_reviews` (+ histórico): contas do GamePro ID sem assinatura viva, analisadas uma a uma.
--    Toda decisão exige justificativa e fica registrada; a concessão manual não mexe na Stripe.
--  - `billing_subscriptions.last_payment_issue`: último problema de cobrança (só o tipo, sem dado de cartão),
--    usado para explicar o aviso de pagamento nas plataformas.

create table billing_migration_exclusions (
  stripe_subscription_id text primary key check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  livemode boolean not null,
  reason text not null check (length(reason) between 10 and 500),
  decided_by_owner boolean not null default true,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table billing_migration_exclusions enable row level security;

create table billing_review_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'duplicate_subscription', 'duplicate_customer_email', 'same_payment_method', 'lost_dispute',
    'owner_excluded', 'identity_pending', 'sync_problem', 'webhook_failed')),
  -- Chave estável da suspeita: a detecção repetida atualiza o mesmo item em vez de criar outro.
  dedupe_key text not null unique check (length(dedupe_key) between 3 and 300),
  livemode boolean not null,
  title text not null check (length(title) between 3 and 200),
  -- Só identificadores da Stripe/Core e motivos; nunca fingerprint, número de cartão ou e-mail completo.
  details jsonb not null default '{}',
  status text not null default 'open'
    check (status in ('open', 'acknowledged', 'resolved', 'ignored_by_owner')),
  decision_reason text check (decision_reason is null or length(decision_reason) between 10 and 500),
  decided_by uuid references users (id) on delete set null,
  decided_at timestamptz,
  last_detected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index billing_review_items_open on billing_review_items (status, kind, last_detected_at desc);
alter table billing_review_items enable row level security;

create table billing_access_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references users (id) on delete restrict,
  origin text not null check (length(origin) between 3 and 80),
  category text not null check (length(category) between 3 and 80),
  -- Resumo lido da Stripe (status das assinaturas, faturas pagas, total, último pagamento, disputas).
  stripe_summary jsonb not null default '{}',
  refreshed_at timestamptz,
  decision text not null default 'pending'
    check (decision in ('pending', 'granted', 'granted_temporary', 'denied', 'revoked')),
  decision_until timestamptz,
  decided_by uuid references users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table billing_access_reviews enable row level security;

create table billing_access_review_history (
  id bigint generated always as identity primary key,
  review_id uuid not null references billing_access_reviews (id) on delete restrict,
  action text not null check (action in ('created', 'refreshed', 'granted', 'granted_temporary', 'denied', 'revoked')),
  reason text check (reason is null or length(reason) <= 500),
  until timestamptz,
  actor_user_id uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index billing_access_review_history_review on billing_access_review_history (review_id, created_at desc);
alter table billing_access_review_history enable row level security;

alter table billing_subscriptions add column if not exists last_payment_issue text
  check (last_payment_issue is null or last_payment_issue in ('payment_failed', 'action_required'));
alter table billing_subscriptions add column if not exists last_payment_issue_at timestamptz;

-- Revisão manual a partir da origem 'legacy_review' na concessão.
alter table entitlement_grants drop constraint if exists entitlement_grants_source_type_check;
alter table entitlement_grants add constraint entitlement_grants_source_type_check
  check (source_type in ('subscription', 'manual', 'import', 'legacy_review'));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.billing_migration_exclusions as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.billing_review_items as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.billing_access_reviews as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.billing_access_review_history as permissive for all
      to core_app using (true) with check (true);
  end if;
end $$;
