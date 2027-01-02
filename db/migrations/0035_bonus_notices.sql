-- GamePro Core — 0035: aviso por e-mail quando um bônus do anual abre (pedido do dono, 02/01/2027). Aditiva.
-- Uma linha por pessoa e bônus já avisado, para ninguém receber o mesmo aviso duas vezes.
create table if not exists bonus_notices (
  user_id uuid not null references users (id) on delete cascade,
  bonus_slug text not null check (bonus_slug ~ '^[a-z0-9-]{1,80}$'),
  notified_at timestamptz not null default now(),
  primary key (user_id, bonus_slug)
);
alter table bonus_notices enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    execute 'grant select, insert, update, delete on public.bonus_notices to core_app';
    if not exists (select 1 from pg_policies where schemaname = 'public'
                     and tablename = 'bonus_notices' and policyname = 'core_app_runtime') then
      execute 'create policy core_app_runtime on public.bonus_notices as permissive for all
                 to core_app using (true) with check (true)';
    end if;
  end if;
end $$;
