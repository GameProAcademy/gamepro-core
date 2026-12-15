-- GamePro Core — 0003: tokens de uso único (verificação de e-mail, recuperação de senha) e outbox de e-mail.

-- Só o hash SHA-256 do token é gravado; o valor em claro existe apenas no link enviado ao usuário.
create table one_time_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  purpose text not null check (purpose in ('email_verify', 'password_reset')),
  token_hash text not null unique check (token_hash ~ '^[A-Za-z0-9_-]{43}$'),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  requested_ip inet,
  check (expires_at > created_at)
);
create index one_time_tokens_user_purpose on one_time_tokens (user_id, purpose, created_at desc);

-- Outbox transacional. Em modo SMTP o corpo é apagado após o envio (o link contém um token).
-- Em modo `outbox` (staging sem provedor) a mensagem fica `held` e nada é enviado.
create table email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users (id) on delete set null,
  to_address text not null,
  template text not null,
  locale text not null check (locale in ('pt-BR', 'en', 'es', 'fr', 'pt-PT')),
  subject text not null,
  html text,
  text_body text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'held')),
  attempts int not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index email_outbox_due on email_outbox (next_attempt_at) where status = 'pending';

alter table one_time_tokens enable row level security;
alter table email_outbox enable row level security;
