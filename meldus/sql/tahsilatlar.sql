-- Tahsilat makbuzu kayıtları (seri harfi + sıra sayısı, birlikte benzersiz)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.tahsilatlar (
  seri text not null default 'A',
  sira integer not null,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (seri, sira)
);

create index if not exists idx_tahsilatlar_musteri on public.tahsilatlar (musteri);
create index if not exists idx_tahsilatlar_updated on public.tahsilatlar (updated_at desc);

alter table public.tahsilatlar enable row level security;

drop policy if exists "tahsilatlar_select" on public.tahsilatlar;
create policy "tahsilatlar_select" on public.tahsilatlar for select using (true);

drop policy if exists "tahsilatlar_insert" on public.tahsilatlar;
create policy "tahsilatlar_insert" on public.tahsilatlar for insert with check (true);

drop policy if exists "tahsilatlar_update" on public.tahsilatlar;
create policy "tahsilatlar_update" on public.tahsilatlar for update using (true) with check (true);

drop policy if exists "tahsilatlar_delete" on public.tahsilatlar;
create policy "tahsilatlar_delete" on public.tahsilatlar for delete using (true);
