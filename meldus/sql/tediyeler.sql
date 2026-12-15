-- Tediye makbuzu kayıtları (seri harfi + sıra sayısı, birlikte benzersiz)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.tediyeler (
  seri text not null default 'A',
  sira integer not null,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (seri, sira)
);

create index if not exists idx_tediyeler_musteri on public.tediyeler (musteri);
create index if not exists idx_tediyeler_updated on public.tediyeler (updated_at desc);

alter table public.tediyeler enable row level security;

drop policy if exists "tediyeler_select" on public.tediyeler;
create policy "tediyeler_select" on public.tediyeler for select using (true);

drop policy if exists "tediyeler_insert" on public.tediyeler;
create policy "tediyeler_insert" on public.tediyeler for insert with check (true);

drop policy if exists "tediyeler_update" on public.tediyeler;
create policy "tediyeler_update" on public.tediyeler for update using (true) with check (true);

drop policy if exists "tediyeler_delete" on public.tediyeler;
create policy "tediyeler_delete" on public.tediyeler for delete using (true);
