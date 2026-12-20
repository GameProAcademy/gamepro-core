-- GamePro Core — 0019: contas nas plataformas (decisão do dono, 20/12/2026). Aditiva.
-- 1) Toda conta do GamePro ID ganha conta em cada plataforma já no cadastro (aviso assinado ao produto).
-- 2) A pessoa vê no painel onde tem conta e pode inativar, reativar ou excluir por plataforma.
alter table oauth_clients add column events_uri text
  check (events_uri is null or events_uri ~ '^https://' or events_uri ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/');

create table user_product_accounts (
  user_id uuid not null references users (id) on delete cascade,
  app_key text not null references billing_applications (app_key),
  status text not null check (status in ('provisioning', 'active', 'inactive', 'deleting', 'deleted')),
  -- Resposta do produto ao último aviso (created, already_linked, conflict, blocked…), para o painel e o suporte.
  last_result text check (last_result is null or length(last_result) <= 80),
  status_changed_at timestamptz not null default now(),
  primary key (user_id, app_key)
);
alter table user_product_accounts enable row level security;

-- Fila de avisos GamePro ID → produto (JWT assinado). Entrega com novas tentativas; nunca e-mail.
create table product_events (
  id bigint generated always as identity primary key,
  client_id text not null references oauth_clients (client_id) on delete cascade,
  app_key text not null,
  user_id uuid references users (id) on delete set null,
  type text not null check (type in ('account.provision', 'account.deactivate', 'account.reactivate', 'account.delete')),
  data jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'delivered', 'dead')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text check (last_error is null or length(last_error) <= 200),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index product_events_due on product_events (next_attempt_at) where status = 'pending';
alter table product_events enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.user_product_accounts as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.product_events as permissive for all
      to core_app using (true) with check (true);
  end if;
end
$$;

-- Criar conta com FACEIT: o e-mail que a FACEIT informa (e se ela o confirmou) fica no estado da ida e
-- volta só até a interação terminar; serve para criar a conta, nunca para unir contas.
alter table external_auth_states add column resolved_email text
  check (resolved_email is null or length(resolved_email) <= 254);
alter table external_auth_states add column resolved_email_verified boolean not null default false;
