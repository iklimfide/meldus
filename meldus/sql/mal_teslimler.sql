-- Mal teslim fiş kayıtları (seri harfi + sıra sayısı, birlikte benzersiz)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.mal_teslimler (
  seri text not null default 'A',
  sira integer not null,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (seri, sira)
);

alter table public.mal_teslimler add column if not exists seri text;
update public.mal_teslimler
set seri = upper(substring(coalesce(seri, payload->>'siraPrefix', payload->>'siraText', 'A') from '^[A-Za-z]+'))
where seri is null or seri ~ '[0-9]';
update public.mal_teslimler set seri = 'A' where seri is null or seri = '';
alter table public.mal_teslimler alter column seri set default 'A';
alter table public.mal_teslimler alter column seri set not null;

alter table public.mal_teslimler drop constraint if exists mal_teslimler_pkey;
alter table public.mal_teslimler drop constraint if exists mal_teslimler_seri_sira_key;
alter table public.mal_teslimler add primary key (seri, sira);

create index if not exists idx_mal_teslimler_musteri on public.mal_teslimler (musteri);
create index if not exists idx_mal_teslimler_updated on public.mal_teslimler (updated_at desc);

alter table public.mal_teslimler enable row level security;

drop policy if exists "mal_teslimler_select" on public.mal_teslimler;
create policy "mal_teslimler_select" on public.mal_teslimler for select using (true);

drop policy if exists "mal_teslimler_insert" on public.mal_teslimler;
create policy "mal_teslimler_insert" on public.mal_teslimler for insert with check (true);

drop policy if exists "mal_teslimler_update" on public.mal_teslimler;
create policy "mal_teslimler_update" on public.mal_teslimler for update using (true) with check (true);

drop policy if exists "mal_teslimler_delete" on public.mal_teslimler;
create policy "mal_teslimler_delete" on public.mal_teslimler for delete using (true);
