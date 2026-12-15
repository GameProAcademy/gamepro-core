-- GamePro Core — 0004: MFA por código enviado por e-mail e link de acesso (autologin).

alter table users add column mfa_email_enabled boolean not null default false;

-- Desafios de MFA: só o HMAC-SHA256 do código de 6 dígitos (chave fora do banco). O desafio de login fica
-- preso à interação OIDC que o originou (interaction_uid) e trava após 5 tentativas erradas.
create table mfa_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  purpose text not null check (purpose in ('sign_in', 'enable', 'disable')),
  code_hmac text not null check (code_hmac ~ '^[A-Za-z0-9_-]{43}$'),
  interaction_uid text,
  attempts int not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > created_at),
  check ((purpose = 'sign_in') = (interaction_uid is not null))
);
create index mfa_challenges_user on mfa_challenges (user_id, purpose, created_at desc);
create index mfa_challenges_interaction on mfa_challenges (interaction_uid) where interaction_uid is not null;
alter table mfa_challenges enable row level security;

-- Link de acesso: mesmo mecanismo de token de uso único, preso à interação OIDC (navegador de origem).
alter table one_time_tokens drop constraint one_time_tokens_purpose_check;
alter table one_time_tokens
  add constraint one_time_tokens_purpose_check
  check (purpose in ('email_verify', 'password_reset', 'login_link'));
alter table one_time_tokens add column context text;
alter table one_time_tokens
  add constraint one_time_tokens_login_link_context
  check ((purpose = 'login_link') = (context is not null));
