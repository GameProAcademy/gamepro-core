-- GamePro Core — 0014: senha herdada de outro produto, migrada por prova de posse (ADR-0012). Aditiva.
--
-- Contas trazidas da Academy (Supabase Auth, bcrypt) não têm hash no Core: nenhum hash de senha é copiado
-- entre bancos. No primeiro login, o Core confere a senha no Auth de origem (prova de posse), grava o hash
-- Argon2id dele mesmo e marca `migrated_at`. A partir daí a origem não é mais consultada.
create table legacy_credentials (
  user_id uuid primary key references users (id),
  source text not null check (source in ('academy')),
  source_user_id uuid not null,
  created_at timestamptz not null default now(),
  migrated_at timestamptz,
  unique (source, source_user_id)
);
alter table legacy_credentials enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.legacy_credentials as permissive for all to core_app
      using (true) with check (true);
  end if;
end
$$;
