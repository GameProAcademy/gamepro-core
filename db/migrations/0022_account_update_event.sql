-- GamePro Core — 0022: aviso `account.update` (21/12/2026). Aditiva.
-- Quando a pessoa muda nome, nick ou país no GamePro ID, as plataformas onde ela tem conta recebem os
-- dados novos; o estado da conta (ativa, inativa…) não muda.
alter table product_events drop constraint if exists product_events_type_check;
alter table product_events add constraint product_events_type_check
  check (type in ('account.provision', 'account.update', 'account.deactivate', 'account.reactivate', 'account.delete'));
