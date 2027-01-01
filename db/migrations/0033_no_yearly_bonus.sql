-- GamePro Core — 0033: acaba o "conteúdo bônus" exclusivo do anual (decisão do dono, 01/01/2027).
-- Mensal e anual passam a ter os mesmos direitos. Nada é apagado: benefício e política ficam inativos e os direitos já
-- concedidos são revogados com histórico. `all_access`, que é o que abre a Academy, não muda para ninguém.
insert into gamepro_plan_history (plan_id, action, detail)
select plan_id, 'benefit.disabled', jsonb_build_object('app_key', app_key, 'entitlement_key', entitlement_key)
  from gamepro_plan_entitlements where entitlement_key = 'bonus_content' and active;

update gamepro_plan_entitlements set active = false, updated_at = now()
 where entitlement_key = 'bonus_content' and active;
update billing_access_policies set active = false
 where entitlement_key = 'bonus_content' and active;

insert into entitlement_history (grant_id, from_status, to_status, reason)
select id, status, 'revoked', 'migration:0033 sem bônus do anual'
  from entitlement_grants where entitlement_key = 'bonus_content' and status <> 'revoked';
update entitlement_grants set status = 'revoked', updated_at = now()
 where entitlement_key = 'bonus_content' and status <> 'revoked';
