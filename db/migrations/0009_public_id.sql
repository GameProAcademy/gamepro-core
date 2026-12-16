-- GamePro Core — 0009: identificador público de 6 caracteres. Aditiva.
--
-- Identificador GamePro: padrão do ecossistema (decisão do dono, 16/12/2026): 6 caracteres aleatórios de
-- [A-Za-z0-9] (62^6 ≈ 5,7·10^10 combinações). É o identificador mostrado ao usuário e enviado aos apps
-- (claim `gamepro_id`). O `users.id` (UUID) continua sendo o `sub` do OIDC e a chave interna: trocar o `sub`
-- quebraria os vínculos já emitidos.

create or replace function gamepro_public_id() returns text
  language plpgsql volatile
  set search_path = pg_catalog
as $$
declare
  alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  result text := '';
begin
  for i in 1..6 loop
    result := result || substr(alphabet, 1 + floor(random() * 62)::int, 1);
  end loop;
  return result;
end
$$;

alter table users add column public_id text;
do $$
declare
  r record;
  candidate text;
begin
  for r in select id from users where public_id is null loop
    loop
      candidate := gamepro_public_id();
      exit when not exists (select 1 from users where public_id = candidate);
    end loop;
    update users set public_id = candidate where id = r.id;
  end loop;
end
$$;
alter table users alter column public_id set default gamepro_public_id();
alter table users alter column public_id set not null;
alter table users add constraint users_public_id_format check (public_id ~ '^[A-Za-z0-9]{6}$');
create unique index users_public_id_key on users (public_id);

-- País do usuário: a coluna `user_profiles.country` já existe desde a 0001 (ISO 3166-1 alfa-2). Passa a ser
-- preenchida no cadastro, no perfil ou pela cobrança da Stripe.
