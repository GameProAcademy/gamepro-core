-- GamePro Core — 0031: cada produto pode ser grátis ou pago (decisão do dono, 25/12/2026). Aditiva.
-- Vale com o Pagamento Global ligado. `free`: cadastro aberto e acesso sem Passe. `paid`: só com o Passe GamePro.
-- Todos seguem pagos, como hoje; só o Lobby passa a grátis.
alter table billing_applications add column if not exists pricing text not null default 'paid';
alter table billing_applications drop constraint if exists billing_applications_pricing_check;
alter table billing_applications add constraint billing_applications_pricing_check
  check (pricing in ('free', 'paid'));
update billing_applications set pricing = 'free' where app_key = 'lobby';

-- Quem começou no Lobby volta para ele, como já acontece na Academy e no Insights.
update oauth_clients set initiate_login_uri = 'https://lobby.gamepro.gg/auth/login'
 where client_id = 'gamepro-lobby-web' and initiate_login_uri is null;
