-- GamePro Core — 0024: dados do cliente no espelho e mercado regional dos preços (21/12/2026). Aditiva.
-- Missão "Global Billing & Identity", lacunas G5 e G8:
--  - `billing_customers` guarda e-mail (normalizado), país e idioma vindos da Stripe (`customer.created`/
--    `customer.updated` e reconciliação). Serve para a migração classificar e para a reivindicação; o e-mail
--    NUNCA vincula conta sozinho (o vínculo exige prova de controle da conta).
--  - `last_customer_event`: eventos de cliente fora de ordem não sobrescrevem dados mais novos.
--  - `gamepro_plan_prices.market`: mercado regional explícito de cada preço (ex.: USD EUA × USD LATAM). A
--    escolha do preço pelo país é do servidor; o navegador só pode pedir um preço da lista fechada.

alter table billing_customers add column if not exists preferred_locale text
  check (preferred_locale is null or preferred_locale in ('pt-BR', 'pt-PT', 'en', 'es', 'fr'));
alter table billing_customers add column if not exists last_customer_event bigint not null default 0;
create index if not exists billing_customers_email on billing_customers (email_normalized)
  where email_normalized is not null;

alter table gamepro_plan_prices add column if not exists market text
  check (market is null or market in ('BR', 'EU', 'GB', 'US', 'LATAM', 'MX', 'AU'));

-- Mercado pelo rótulo do preço na Stripe (os 14 preços ativos do Passe têm rótulo; ver auditoria §2.1).
update gamepro_plan_prices pp
   set market = case pr.nickname
                  when 'Real / Brasil' then 'BR'
                  when 'Euro / Europa' then 'EU'
                  when 'Libras / Reino Unido' then 'GB'
                  when 'Dólar / Estados Unidos' then 'US'
                  when 'Dólar / LATAM' then 'LATAM'
                  when 'Peso / México' then 'MX'
                  when 'Dólar / Austrália' then 'AU'
                end
  from billing_prices pr
 where pr.stripe_price_id = pp.stripe_price_id and pp.market is null;
