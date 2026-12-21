-- GamePro Core — 0029: Pagamento Global — Liga/Desliga (Missão 4.0, 21/12/2026). Aditiva.
-- `billing_settings.payment_mode` ('free' | 'paid') é a fonte única do modo comercial de todas as plataformas.
-- Valor inicial = estado real de hoje: cadastro público aberto e nenhum preço à venda → 'free'.
-- `billing_payment_mode_history` guarda cada troca (quem, antes, depois, quando, justificativa, resultado).
-- `product_events` aceita o aviso de plataforma `commercial.mode` (sem pessoa).

alter table billing_settings drop constraint if exists billing_settings_key_check;
alter table billing_settings add constraint billing_settings_key_check
  check (key in ('trial_days', 'checkout_open', 'payment_mode'));
alter table billing_settings add constraint billing_settings_payment_mode_check
  check (key <> 'payment_mode' or value in ('"free"'::jsonb, '"paid"'::jsonb));

insert into billing_settings (key, value) values ('payment_mode', '"free"'::jsonb)
on conflict (key) do nothing;

create table billing_payment_mode_history (
  id bigint generated always as identity primary key,
  previous_mode text not null check (previous_mode in ('free', 'paid')),
  new_mode text not null check (new_mode in ('free', 'paid')),
  version text not null check (version ~ '^[0-9]{1,19}$'),
  reason text not null check (length(reason) between 10 and 500),
  actor_user_id uuid references users (id) on delete set null,
  result text not null check (result in ('changed', 'resent')),
  created_at timestamptz not null default now()
);
create index billing_payment_mode_history_at on billing_payment_mode_history (created_at desc);
alter table billing_payment_mode_history enable row level security;

alter table product_events drop constraint if exists product_events_type_check;
alter table product_events add constraint product_events_type_check
  check (type in ('account.provision', 'account.update', 'account.deactivate', 'account.reactivate',
                  'account.delete', 'entitlements.update', 'commercial.mode'));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.billing_payment_mode_history as permissive for all
      to core_app using (true) with check (true);
  end if;
end $$;
