-- İrsaliye fiş kayıtları (seri harfi + sıra sayısı, birlikte benzersiz)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.irsaliyeler (
  seri text not null default 'A',
  sira integer not null,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (seri, sira)
);

create index if not exists idx_irsaliyeler_musteri on public.irsaliyeler (musteri);
create index if not exists idx_irsaliyeler_updated on public.irsaliyeler (updated_at desc);

alter table public.irsaliyeler enable row level security;

drop policy if exists "irsaliyeler_select" on public.irsaliyeler;
create policy "irsaliyeler_select" on public.irsaliyeler for select using (true);

drop policy if exists "irsaliyeler_insert" on public.irsaliyeler;
create policy "irsaliyeler_insert" on public.irsaliyeler for insert with check (true);

drop policy if exists "irsaliyeler_update" on public.irsaliyeler;
create policy "irsaliyeler_update" on public.irsaliyeler for update using (true) with check (true);

drop policy if exists "irsaliyeler_delete" on public.irsaliyeler;
create policy "irsaliyeler_delete" on public.irsaliyeler for delete using (true);
