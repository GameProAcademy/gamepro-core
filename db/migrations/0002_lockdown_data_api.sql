-- GamePro Core — 0002: nenhuma tabela do Core é acessível pela Data API do Supabase.
-- O frontend nunca fala com o banco; só o backend (conexão direta como dono das tabelas).
-- RLS ligada sem políticas = negação total para anon/authenticated. Toda migration futura
-- deve fazer o mesmo (há teste que falha se alguma tabela de `public` estiver sem RLS).
do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;

  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
    execute 'alter default privileges in schema public revoke all on tables from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
  end if;
end
$$;
