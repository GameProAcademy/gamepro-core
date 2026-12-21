-- GamePro Core — 0025: link mágico de boas-vindas após a compra (21/12/2026). Aditiva.
-- Missão "Global Billing & Identity" (onboarding): a conta criada depois do pagamento confirmado recebe, no
-- e-mail de boas-vindas, um link de acesso de uso único (24 h, guardado só como hash) e o link para definir a
-- senha (72 h). O link de acesso não depende de uma tela de login aberta (sem `context`).
alter table one_time_tokens drop constraint one_time_tokens_purpose_check;
alter table one_time_tokens
  add constraint one_time_tokens_purpose_check
  check (purpose in ('email_verify', 'password_reset', 'login_link', 'billing_claim', 'welcome_login'));
