-- GamePro Core — 0013: OpenID Connect Back-Channel Logout 1.0 por client (ADR-0012). Aditiva.
-- Logout global, bloqueio e perda de acesso ao produto avisam o produto, que derruba a sessão local.
-- https sem fragmento; http só em loopback (testes/dev) — o adapter ignora loopback em produção.
alter table oauth_clients add column backchannel_logout_uri text
  check (backchannel_logout_uri is null or (
    position('#' in backchannel_logout_uri) = 0 and (
      backchannel_logout_uri ~ '^https://'
      or backchannel_logout_uri ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/')));
