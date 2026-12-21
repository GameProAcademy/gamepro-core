-- GamePro Core — 0023: catálogo interno de planos e aviso de direitos às plataformas (21/12/2026). Aditiva.
-- Missão "Global Billing & Identity" (lacunas G2–G4 da auditoria 2026-12-21):
--  - Um plano GamePro tem ID imutável e slug, e reúne vários preços Stripe (moeda × ciclo × modo). O preço
--    deixa de ser "o plano"; um preço pertence a no máximo um plano.
--  - As plataformas incluídas no plano vêm do registro central `billing_applications` e o administrador
--    as edita. Mudar benefícios recalcula os direitos dos assinantes; preço e assinatura não mudam.
--  - Toda mudança de plano fica em `gamepro_plan_history`.
--  - `entitlements.update`: aviso assinado com a foto atual dos direitos da pessoa naquela plataforma.
-- `billing_access_policies` continua valendo para preços que não estão em nenhum plano (compatibilidade).

create table gamepro_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z][a-z0-9_]{1,47}$'),
  name text not null check (length(name) between 1 and 80),
  description text check (description is null or length(description) <= 500),
  status text not null default 'active' check (status in ('draft', 'active', 'inactive')),
  -- Produto Stripe do plano em cada modo: preços novos desses produtos entram no plano na sincronização.
  stripe_product_id text,
  stripe_test_product_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table gamepro_plans enable row level security;

create table gamepro_plan_prices (
  stripe_price_id text not null,
  livemode boolean not null,
  plan_id uuid not null references gamepro_plans (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (stripe_price_id, livemode)
);
create index gamepro_plan_prices_plan on gamepro_plan_prices (plan_id);
alter table gamepro_plan_prices enable row level security;

create table gamepro_plan_entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references gamepro_plans (id) on delete restrict,
  app_key text not null references billing_applications (app_key),
  entitlement_key text not null default 'all_access' check (entitlement_key ~ '^[a-z][a-z0-9_]{1,47}$'),
  -- null = vale para mensal e anual; 'year' = só no anual (ex.: conteúdo bônus).
  recurring_interval text check (recurring_interval is null or recurring_interval in ('month', 'year')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index gamepro_plan_entitlements_uniq
  on gamepro_plan_entitlements (plan_id, app_key, entitlement_key, coalesce(recurring_interval, '*'));
alter table gamepro_plan_entitlements enable row level security;

create table gamepro_plan_history (
  id bigint generated always as identity primary key,
  plan_id uuid not null references gamepro_plans (id) on delete restrict,
  actor_user_id uuid references users (id) on delete set null,
  action text not null check (length(action) between 1 and 60),
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index gamepro_plan_history_plan on gamepro_plan_history (plan_id, created_at desc);
alter table gamepro_plan_history enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.gamepro_plans as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.gamepro_plan_prices as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.gamepro_plan_entitlements as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.gamepro_plan_history as permissive for all
      to core_app using (true) with check (true);
  end if;
end
$$;

-- Plano inicial: o Passe (produto Live `prod_MtQPESsspzMqbw` e espelho de teste `prod_VodPVzv2LLu9ze`), com os
-- mesmos benefícios das políticas atuais. Os preços entram pelo espelho do catálogo; nenhum é liberado para venda.
insert into gamepro_plans (slug, name, description, stripe_product_id, stripe_test_product_id)
values ('passe', 'Passe GamePro', 'Acesso às plataformas GamePro incluídas no Passe.', 'prod_MtQPESsspzMqbw',
        'prod_VodPVzv2LLu9ze')
on conflict (slug) do nothing;

insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id)
select p.stripe_price_id, p.livemode, (select id from gamepro_plans where slug = 'passe')
  from billing_prices p
 where p.stripe_product_id in ('prod_MtQPESsspzMqbw', 'prod_VodPVzv2LLu9ze')
   and p.recurring_interval is not null
on conflict do nothing;

insert into gamepro_plan_entitlements (plan_id, app_key, entitlement_key, recurring_interval, active)
select (select id from gamepro_plans where slug = 'passe'), a.app_key, a.entitlement_key,
       a.recurring_interval, bool_or(a.active)
  from billing_access_policies a
 where a.stripe_product_id in ('prod_MtQPESsspzMqbw', 'prod_VodPVzv2LLu9ze')
 group by a.app_key, a.entitlement_key, a.recurring_interval
on conflict do nothing;

insert into gamepro_plan_history (plan_id, action, detail)
select id, 'plan.created', '{"source":"migration 0023"}'::jsonb from gamepro_plans where slug = 'passe';

alter table product_events drop constraint if exists product_events_type_check;
alter table product_events add constraint product_events_type_check
  check (type in ('account.provision', 'account.update', 'account.deactivate', 'account.reactivate',
                  'account.delete', 'entitlements.update'));
