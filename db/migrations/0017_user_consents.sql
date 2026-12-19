-- GamePro Core — 0017: aceite dos Termos de Uso e consentimento de novidades por e-mail no cadastro do
-- GamePro ID (única forma de criar conta no ecossistema desde 19/12/2026). Aditiva.
-- Uma linha por decisão (versão + hora); nunca sobrescrita. Termos e marketing nunca se misturam:
-- marketing nunca é condição para criar a conta.
create table user_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references users (id) on delete cascade,
  kind text not null check (kind in ('terms', 'marketing')),
  version text not null check (length(version) between 1 and 80),
  granted boolean not null,
  source text not null default 'register' check (source in ('register', 'account')),
  recorded_at timestamptz not null default now()
);
create index user_consents_user on user_consents (user_id, kind, recorded_at desc);
alter table user_consents enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.user_consents as permissive for all to core_app
      using (true) with check (true);
  end if;
end
$$;
