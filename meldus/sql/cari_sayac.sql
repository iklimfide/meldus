-- Mal teslim / İrsaliye / Tahsilat / Tediye: seri harfi (on_ek) + sıra sayısı. Varsayılan A / 100.
-- Supabase SQL Editor’da çalıştırın.

create table if not exists public.cari_sayac (
  id text primary key,
  sira integer not null default 100,
  updated_at timestamptz default now()
);

alter table public.cari_sayac add column if not exists on_ek text default 'A';
alter table public.cari_sayac alter column sira set default 100;

insert into public.cari_sayac (id, sira, on_ek)
values
  ('mal_teslim', 100, 'A'),
  ('irsaliye', 100, 'A'),
  ('tahsilat', 100, 'A'),
  ('tediye', 100, 'A'),
  ('gr', 100, 'A')
on conflict (id) do nothing;

update public.cari_sayac
set on_ek = 'A'
where on_ek is null or on_ek = '';

update public.cari_sayac
set sira = 100, on_ek = coalesce(nullif(on_ek, ''), 'A'), updated_at = now()
where id = 'mal_teslim' and sira = 20000;

alter table public.cari_sayac enable row level security;

drop policy if exists "cari_sayac_select" on public.cari_sayac;
create policy "cari_sayac_select" on public.cari_sayac for select using (true);

drop policy if exists "cari_sayac_insert" on public.cari_sayac;
create policy "cari_sayac_insert" on public.cari_sayac for insert with check (true);

drop policy if exists "cari_sayac_update" on public.cari_sayac;
create policy "cari_sayac_update" on public.cari_sayac for update using (true) with check (true);
