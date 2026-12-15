-- GamePro Core — 0007: policy de runtime nas tabelas criadas por 0006_billing_operations.
-- Duas migrations receberam o prefixo 0006 em PRs paralelos (#24 e #25). Num banco novo, a ordem por nome aplica
-- billing_operations antes de runtime_role_policies, e tudo fica coberto. No staging, porém, a 0006_runtime já
-- estava aplicada quando a 0006_billing chegou: as 5 tabelas novas ficaram sem `core_app_runtime`, e a role de
-- runtime via 0 linhas nelas. Esta migration repete o laço idempotente da ADR-0010 (dono ≠ runtime). Não é
-- destrutiva e não faz nada onde `core_app` não existe.
do $$
declare
  t record;
begin
  if not exists (select 1 from pg_roles where rolname = 'core_app') then
    return;
  end if;
  for t in select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    if not exists (select 1 from pg_policies
                    where schemaname = 'public' and tablename = t.relname and policyname = 'core_app_runtime') then
      execute format(
        'create policy core_app_runtime on public.%I as permissive for all to core_app using (true) with check (true)',
        t.relname);
    end if;
  end loop;
end
$$;
