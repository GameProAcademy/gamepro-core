-- GamePro Core — 0015: foto global do perfil (Identity 2.0). Aditiva.
-- Uma foto por conta, já processada pelo Core (quadrado 256 px, WebP, sem metadados EXIF/GPS). É a fonte
-- oficial: os produtos recebem a URL na claim `picture` e não guardam outra cópia como verdade.
create table user_avatars (
  user_id uuid primary key references users (id) on delete cascade,
  content bytea not null check (octet_length(content) between 1 and 262144),
  mime text not null check (mime = 'image/webp'),
  etag text not null check (etag ~ '^[0-9a-f]{16}$'),
  updated_at timestamptz not null default now()
);
alter table user_avatars enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'core_app') then
    create policy core_app_runtime on public.user_avatars as permissive for all to core_app
      using (true) with check (true);
  end if;
end
$$;
