-- GamePro Core — 0006: separa o dono das tabelas (migrations) da role de runtime (`core_app`). ADR-0010.
-- Antes: `core_app` era dona das tabelas e o dono ignora RLS. Agora as tabelas pertencem a uma role de
-- migração (`core_owner` no Neon) e `core_app` só tem DML. Como RLS está ligado e não há FORCE, uma role
-- que não é dona vê 0 linhas sem policy: esta policy libera exatamente a role de runtime e mais ninguém.
-- `anon`/`authenticated` (Supabase) e qualquer outra role continuam sem grant e sem policy.
-- Idempotente e não destrutiva; onde `core_app` não existe (testes, outros ambientes) não faz nada.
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
