-- GamePro Core — 0026: vínculo por reivindicação do titular (21/12/2026). Aditiva.
-- Assinatura importada cujo e-mail já tem GamePro ID fica pendente; o vínculo só acontece quando o titular,
-- logado com esse e-mail verificado, confirma no painel (método `claim`). O e-mail sozinho nunca vincula.
alter table billing_customer_links drop constraint if exists billing_customer_links_method_check;
alter table billing_customer_links add constraint billing_customer_links_method_check
  check (method in ('checkout', 'import', 'admin', 'auto_created', 'claim'));
