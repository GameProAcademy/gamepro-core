-- GamePro Core — 0018: FACEIT ligado ao GamePro ID (decisão do dono 19/12/2026: o FACEIT é ligado na
-- identidade global e vale para todas as plataformas). Aditiva.
-- A ligação é SEMPRE por provedor + id da conta FACEIT (guid), provado por OAuth; nunca por e-mail.
create table user_external_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  provider text not null check (provider in ('faceit')),
  subject text not null check (length(subject) between 1 and 128),
  nickname text check (nickname is null or length(nickname) <= 64),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (provider, subject),
  unique (user_id, provider)
);
alter table user_external_identities enable row level security;

-- Estados de ida e volta do OAuth do FACEIT (PKCE): uso único, curtos. Só hashes do state e do
-- tíquete; o verificador PKCE vive só enquanto a ida e volta dura.
create table external_auth_states (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('faceit')),
  purpose text not null check (purpose in ('login', 'link')),
  state_hash text not null unique,
  code_verifier text not null,
  interaction_uid text,
  user_id uuid references users (id) on delete cascade,
  resolved_subject text,
  resolved_nickname text,
  ticket_hash text unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  linked_at timestamptz,
  check ((purpose = 'login') = (interaction_uid is not null)),
  check ((purpose = 'link') = (user_id is not null))
);
create index external_auth_states_uid on external_auth_states (interaction_uid);
alter table external_auth_states enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.user_external_identities as permissive for all
      to core_app using (true) with check (true);
    create policy core_app_runtime on public.external_auth_states as permissive for all
      to core_app using (true) with check (true);
  end if;
end
$$;
