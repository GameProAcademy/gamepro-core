-- GamePro Core — 0036: o Lobby passa a saber quem tem o Passe (pedido do dono, 02/01/2027). Só enfileira avisos.
-- Daqui em diante cada mudança de direito avisa sozinha (billing/entitlement-events.ts); esta é a primeira foto de quem
-- já tem. A regra é a mesma de `passState`. O aviso leva só a situação: nada de plano, valor ou fatura.
-- Para desfazer: nada a desfazer no banco; sem o código novo, o Lobby fica com a última situação recebida.
with rights as (
  select g.user_id, g.app_key, g.source_type from entitlement_grants g
   where g.status in ('active', 'grace') and g.starts_at <= now() and g.entitlement_key = 'all_access'
     and g.app_key in ('cs2pro', 'academy')
  union all
  select r.user_id, a.app_key, 'admin' from admin_role_assignments r
    cross join (values ('cs2pro'), ('academy')) as a (app_key)
   where r.role = 'super_admin' and r.revoked_at is null
), per_app as (
  select user_id, app_key, bool_or(source_type in ('subscription', 'admin')) as paid from rights group by 1, 2
), holders as (
  select user_id, bool_and(paid) as paid from per_app group by 1 having count(*) = 2
)
insert into product_events (client_id, app_key, user_id, type, data)
select c.client_id, c.application_key, u.id, 'entitlements.update',
       jsonb_build_object('gamepro_id', u.public_id,
                          'version', ((extract(epoch from clock_timestamp()) * 1000000)::bigint)::text,
                          'pass', case when h.paid then 'subscriber' else 'access' end)
  from holders h
  join users u on u.id = h.user_id and u.status = 'active'
  join oauth_clients c on c.application_key = 'lobby' and c.status = 'active' and c.events_uri is not null;
