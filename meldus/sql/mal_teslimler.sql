-- Mal teslim fiş kayıtları
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.mal_teslimler (
  sira integer primary key,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now()
);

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
