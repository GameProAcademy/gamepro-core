-- GamePro Core — 0027: IDs de disputa da Stripe começam com `du_` (além do antigo `dp_`) (21/12/2026).
-- Achado da auditoria de 21/12: a disputa real `du_1UC9siH3…` não cabia na regra `^dp_`; um webhook de disputa
-- de verdade falharia (dead-letter) e o acesso não seria retido. Aditiva: só amplia o check.
alter table billing_disputes drop constraint if exists billing_disputes_stripe_dispute_id_check;
alter table billing_disputes add constraint billing_disputes_stripe_dispute_id_check
  check (stripe_dispute_id ~ '^(dp|du)_[A-Za-z0-9]+$');
