-- GamePro Core — 0001: identidade central (GamePro ID) e armazenamento OIDC.
-- Banco próprio do Core. Não compartilhado com CS2 PRO (Lovable Cloud) nem com a Academy.

-- Identidade imutável: users.id é o gamepro_user_id e o `sub` emitido pelo GamePro ID.
create table users (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'active'
    check (status in ('active', 'locked', 'suspended', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table user_profiles (
  user_id uuid primary key references users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  preferred_locale text not null default 'pt-BR'
    check (preferred_locale in ('pt-BR', 'en', 'es', 'fr', 'pt-PT')),
  country char(2) check (country ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);

-- E-mail não é chave de relacionamento entre aplicações; é só um identificador de login.
create table user_emails (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254),
  email_normalized text not null check (email_normalized = lower(email_normalized)),
  is_primary boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (email_normalized)
);
create unique index user_emails_one_primary on user_emails (user_id) where is_primary;

create table credentials (
  user_id uuid primary key references users (id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

-- OAuth/OIDC clients (um por aplicação GamePro). Segredos de clientes confidenciais ficam
-- cifrados (AES-256-GCM, chave fora do banco) — ver ADR-0004.
create table oauth_clients (
  client_id text primary key check (client_id ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
  application_key text not null check (application_key ~ '^[a-z0-9][a-z0-9_.-]{1,63}$'),
  name text not null,
  client_type text not null check (client_type in ('public', 'confidential')),
  first_party boolean not null default true,
  redirect_uris text[] not null check (cardinality(redirect_uris) > 0),
  post_logout_redirect_uris text[] not null default '{}',
  allowed_scopes text[] not null default '{openid,email,profile}',
  secret_ciphertext text,
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((client_type = 'confidential') = (secret_ciphertext is not null))
);

-- Armazenamento genérico do oidc-provider (sessões, códigos, tokens, grants, interações).
create table oidc_payloads (
  model text not null,
  id text not null,
  payload jsonb not null,
  grant_id text,
  user_code text,
  uid text,
  expires_at timestamptz,
  consumed_at timestamptz,
  primary key (model, id)
);
create index oidc_payloads_grant on oidc_payloads (grant_id) where grant_id is not null;
create index oidc_payloads_uid on oidc_payloads (uid) where uid is not null;
create index oidc_payloads_user_code on oidc_payloads (user_code) where user_code is not null;
create index oidc_payloads_expires on oidc_payloads (expires_at) where expires_at is not null;

-- Trilha de auditoria append-only.
create table audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid references users (id),
  actor_type text not null check (actor_type in ('user', 'admin', 'system', 'client')),
  action text not null,
  target_type text,
  target_id text,
  outcome text not null check (outcome in ('success', 'failure', 'denied')),
  ip inet,
  user_agent text,
  metadata jsonb not null default '{}'
);
create index audit_logs_actor on audit_logs (actor_user_id, occurred_at desc);
create index audit_logs_action on audit_logs (action, occurred_at desc);
