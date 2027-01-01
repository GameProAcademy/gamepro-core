-- GamePro Core — 0032: origem de cada assinatura (medição de vendas, pedido do dono, 01/01/2027). Aditiva.
-- Uma linha por assinatura criada no checkout do Core: de que canal a pessoa veio e em que botão tocou. Sem
-- e-mail, IP ou nome. `ga_*` só existe para quem aceitou a medição no gamepro.gg.
create table if not exists billing_attributions (
  stripe_subscription_id text primary key check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  livemode boolean not null,
  source text not null check (length(source) between 1 and 80),
  medium text not null check (length(medium) between 1 and 80),
  campaign text check (length(campaign) <= 80),
  page text check (length(page) <= 80),
  cta text check (length(cta) <= 80),
  ga_client_id text check (length(ga_client_id) <= 64),
  ga_session_id text check (length(ga_session_id) <= 32),
  ga_trial_at timestamptz,
  ga_purchase_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists billing_attributions_ga_due on billing_attributions (created_at)
  where ga_client_id is not null and ga_purchase_at is null;
alter table billing_attributions enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    execute 'grant select, insert, update, delete on public.billing_attributions to core_app';
    if not exists (select 1 from pg_policies where schemaname = 'public'
                     and tablename = 'billing_attributions' and policyname = 'core_app_runtime') then
      execute 'create policy core_app_runtime on public.billing_attributions as permissive for all
                 to core_app using (true) with check (true)';
    end if;
  end if;
end $$;
