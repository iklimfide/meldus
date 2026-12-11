-- Mal teslim seri no (20000’den başlar)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.cari_sayac (
  id text primary key,
  sira integer not null default 20000,
  updated_at timestamptz default now()
);

insert into public.cari_sayac (id, sira)
values ('mal_teslim', 20000)
on conflict (id) do nothing;

alter table public.cari_sayac enable row level security;

drop policy if exists "cari_sayac_select" on public.cari_sayac;
create policy "cari_sayac_select" on public.cari_sayac for select using (true);

drop policy if exists "cari_sayac_insert" on public.cari_sayac;
create policy "cari_sayac_insert" on public.cari_sayac for insert with check (true);

drop policy if exists "cari_sayac_update" on public.cari_sayac;
create policy "cari_sayac_update" on public.cari_sayac for update using (true) with check (true);
