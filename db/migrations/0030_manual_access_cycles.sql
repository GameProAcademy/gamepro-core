-- GamePro Core — 0030: contas com liberação manual do admin (decisão do dono, 21/12/2026). Aditiva.
-- As contas da revisão de acesso legado passam a ser "contas com liberação manual": não seguem as regras de
-- pagamento; ficam liberadas pelo ciclo que o admin escolhe (semana, mês, ano ou sem limite) e só o admin
-- pausa, retoma, bloqueia ou exclui. Recebem todos os e-mails normalmente.
alter table billing_access_reviews add column if not exists cycle text
  check (cycle is null or cycle in ('week', 'month', 'year', 'unlimited'));

alter table billing_access_reviews drop constraint if exists billing_access_reviews_decision_check;
alter table billing_access_reviews add constraint billing_access_reviews_decision_check
  check (decision in ('pending', 'granted', 'granted_temporary', 'denied', 'revoked', 'paused'));

alter table billing_access_review_history drop constraint if exists billing_access_review_history_action_check;
alter table billing_access_review_history add constraint billing_access_review_history_action_check
  check (action in ('created', 'refreshed', 'granted', 'granted_temporary', 'denied', 'revoked', 'paused',
                    'resumed', 'password_reset_sent'));
