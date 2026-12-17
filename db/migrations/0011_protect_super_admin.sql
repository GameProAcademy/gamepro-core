-- GamePro Core — 0011: a função super_admin é permanente. Aditiva.
--
-- Decisão do dono (16/12/2026): por segurança, ninguém pode remover um super administrador, nem ele mesmo.
-- A aplicação já recusa (tela e rota); este gatilho garante o mesmo no banco: nenhuma atribuição de
-- super_admin pode ser revogada, apagada ou trocada de pessoa/função. Desfazer exige uma migration nova,
-- de propósito.

create or replace function protect_super_admin_role() returns trigger
  language plpgsql
  set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'super_admin' then
      raise exception 'super_admin é permanente e não pode ser apagado' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if old.role = 'super_admin' and (
       new.revoked_at is not null
       or new.role is distinct from old.role
       or new.user_id is distinct from old.user_id
     ) then
    raise exception 'super_admin é permanente e não pode ser revogado' using errcode = 'P0001';
  end if;
  return new;
end
$$;

create trigger admin_role_assignments_protect_super_admin
  before update or delete on admin_role_assignments
  for each row execute function protect_super_admin_role();
