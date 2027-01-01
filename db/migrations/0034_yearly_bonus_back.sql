-- GamePro Core — 0034: o bônus do anual continua (decisão do dono, 01/01/2027, 18:53 BRT; desfaz a 0033). Aditiva.
-- Devolve o benefício, a política e cada direito ao estado de antes da 0033, com histórico.
insert into gamepro_plan_history (plan_id, action, detail)
select plan_id, 'benefit.enabled', jsonb_build_object('app_key', app_key, 'entitlement_key', entitlement_key)
  from gamepro_plan_entitlements where entitlement_key = 'bonus_content' and not active;

update gamepro_plan_entitlements set active = true, updated_at = now()
 where entitlement_key = 'bonus_content' and not active;
update billing_access_policies set active = true
 where entitlement_key = 'bonus_content' and not active;

with last as (
  select distinct on (h.grant_id) h.grant_id, h.from_status, h.reason
    from entitlement_history h order by h.grant_id, h.id desc
), back as (
  update entitlement_grants g set status = last.from_status, updated_at = now()
    from last
   where last.grant_id = g.id and last.reason = 'migration:0033 sem bônus do anual'
     and g.entitlement_key = 'bonus_content' and g.status = 'revoked' and last.from_status is not null
  returning g.id, g.status
)
insert into entitlement_history (grant_id, from_status, to_status, reason)
select id, 'revoked', status, 'migration:0034 bônus do anual mantido' from back;
