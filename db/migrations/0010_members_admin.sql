-- GamePro Core — 0010: administração de membros (painel /account/admin). Aditiva.

-- Rastro de acesso por conta: IP do cadastro e último IP/login (vistos só por administradores; cada
-- consulta à ficha fica auditada). Preenchido pelo `audit()` nos eventos de login e cadastro.
alter table users add column signup_ip inet;
alter table users add column last_ip inet;
alter table users add column last_login_at timestamptz;
-- Bloqueio administrativo: quem, quando e por quê (o status continua em `users.status`).
alter table users add column blocked_at timestamptz;
alter table users add column blocked_by uuid references users (id);
alter table users add column block_reason text check (block_reason is null or length(block_reason) <= 500);

-- Histórico: a trilha de auditoria já tem o IP de cada cadastro e login.
update users u set signup_ip = a.ip
  from (select distinct on (actor_user_id) actor_user_id, ip from audit_logs
         where action = 'auth.register' and outcome = 'success' and ip is not null and actor_user_id is not null
         order by actor_user_id, occurred_at) a
 where a.actor_user_id = u.id and u.signup_ip is null;
update users u set last_ip = a.ip, last_login_at = a.occurred_at
  from (select distinct on (actor_user_id) actor_user_id, ip, occurred_at from audit_logs
         where action in ('auth.login', 'auth.login_link_used', 'auth.mfa_verify', 'auth.register')
           and outcome = 'success' and ip is not null and actor_user_id is not null
         order by actor_user_id, occurred_at desc) a
 where a.actor_user_id = u.id;
create index users_last_login on users (last_login_at desc nulls last);
create index audit_logs_target on audit_logs (target_type, target_id, occurred_at desc);

-- Notas internas da equipe sobre um membro (suporte). Append-only pela aplicação.
create table admin_user_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references users (id),
  author_id uuid not null references users (id),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index admin_user_notes_user on admin_user_notes (user_id, created_at desc);
alter table admin_user_notes enable row level security;

-- Papéis de gestão de membros.
alter table admin_role_assignments drop constraint if exists admin_role_assignments_role_check;
alter table admin_role_assignments add constraint admin_role_assignments_role_check check (role in
  ('super_admin', 'billing_admin', 'billing_support', 'finance_readonly', 'subscription_manager', 'auditor',
   'user_admin', 'user_support'));

-- Policy de runtime (ADR-0010) para a tabela nova.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.admin_user_notes as permissive for all to core_app
      using (true) with check (true);
  end if;
end
$$;
