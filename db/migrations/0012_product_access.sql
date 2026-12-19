-- GamePro Core — 0012: acesso por produto (Identity 2.0, ADR-0012). Aditiva.
--
-- A autenticação é central, mas entrar num produto depende de três camadas, nesta ordem:
--   1. produto desligado globalmente  → ninguém entra;
--   2. exceção individual do Admin    → vale a exceção (permite liberar beta de produto reservado);
--   3. regra padrão                    → produto `enabled` com `default_access` libera para toda conta ativa.
-- Plano pago e entitlements continuam separados (billing): acesso ao produto não concede nada pago.

alter table billing_applications add column launch_status text not null default 'enabled'
  check (launch_status in ('enabled', 'reserved', 'disabled'));
alter table billing_applications add column default_access boolean not null default true;
alter table billing_applications add column sort_order integer not null default 0;
alter table billing_applications add column updated_at timestamptz not null default now();
alter table billing_applications add column updated_by uuid references users (id);

insert into billing_applications (app_key, name) values ('lobby', 'GamePro Lobby') on conflict (app_key) do nothing;
-- Estado inicial (missão Identity 2.0): Insights e Academy ligados; Community e Lobby reservados para lançamento.
update billing_applications set launch_status = 'enabled', default_access = true, sort_order = 10 where app_key = 'cs2pro';
update billing_applications set launch_status = 'enabled', default_access = true, sort_order = 20 where app_key = 'academy';
update billing_applications set launch_status = 'reserved', default_access = false, sort_order = 30 where app_key = 'community';
update billing_applications set launch_status = 'reserved', default_access = false, sort_order = 40 where app_key = 'lobby';

-- Exceção individual: sempre com motivo e autor. Remover a linha devolve a pessoa à regra padrão.
create table user_app_access (
  user_id uuid not null references users (id),
  app_key text not null references billing_applications (app_key),
  allowed boolean not null,
  reason text not null check (length(reason) between 1 and 500),
  set_by uuid not null references users (id),
  set_at timestamptz not null default now(),
  primary key (user_id, app_key)
);

-- Histórico imutável (append-only pela aplicação): estado anterior e novo; null = regra padrão.
create table user_app_access_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references users (id),
  app_key text not null references billing_applications (app_key),
  previous_allowed boolean,
  new_allowed boolean,
  reason text not null check (length(reason) between 1 and 500),
  actor_id uuid not null references users (id),
  occurred_at timestamptz not null default now()
);
create index user_app_access_history_user on user_app_access_history (user_id, occurred_at desc);

-- Mudanças da regra global também ficam registradas.
create table application_settings_history (
  id bigint generated always as identity primary key,
  app_key text not null references billing_applications (app_key),
  previous jsonb not null,
  next jsonb not null,
  reason text not null check (length(reason) between 1 and 500),
  actor_id uuid not null references users (id),
  occurred_at timestamptz not null default now()
);

alter table user_app_access enable row level security;
alter table user_app_access_history enable row level security;
alter table application_settings_history enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.user_app_access as permissive for all to core_app
      using (true) with check (true);
    create policy core_app_runtime on public.user_app_access_history as permissive for all to core_app
      using (true) with check (true);
    create policy core_app_runtime on public.application_settings_history as permissive for all to core_app
      using (true) with check (true);
  end if;
end
$$;
