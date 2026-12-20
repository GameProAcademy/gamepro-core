-- GamePro Core — 0021: volta automática para a plataforma de origem (decisão do dono, 20/12/2026). Aditiva.
-- `initiate_login_uri` (OIDC Dynamic Client Registration, §2): endereço da plataforma que começa o login
-- dela. Quando um login começado numa plataforma se perde (senha redefinida, sessão expirada, entrou
-- direto em id.gamepro.gg), o GamePro ID manda a pessoa de volta para esse endereço.
alter table oauth_clients add column initiate_login_uri text
  check (initiate_login_uri is null or initiate_login_uri ~ '^https://' or initiate_login_uri ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/');
update oauth_clients set initiate_login_uri = 'https://gamepro.network/login' where client_id = 'cs2pro';
update oauth_clients set initiate_login_uri = 'https://gamepro.academy/login' where client_id = 'academy';
