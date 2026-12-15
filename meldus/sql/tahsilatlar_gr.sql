-- GR tahsilat makbuzu kayıtları (seri harfi + sıra sayısı, birlikte benzersiz)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.tahsilatlar_gr (
  seri text not null default 'A',
  sira integer not null,
  tarih text,
  saat text,
  musteri text,
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (seri, sira)
);

create index if not exists idx_tahsilatlar_gr_musteri on public.tahsilatlar_gr (musteri);
create index if not exists idx_tahsilatlar_gr_updated on public.tahsilatlar_gr (updated_at desc);

alter table public.tahsilatlar_gr enable row level security;

drop policy if exists "tahsilatlar_gr_select" on public.tahsilatlar_gr;
create policy "tahsilatlar_gr_select" on public.tahsilatlar_gr for select using (true);

drop policy if exists "tahsilatlar_gr_insert" on public.tahsilatlar_gr;
create policy "tahsilatlar_gr_insert" on public.tahsilatlar_gr for insert with check (true);

drop policy if exists "tahsilatlar_gr_update" on public.tahsilatlar_gr;
create policy "tahsilatlar_gr_update" on public.tahsilatlar_gr for update using (true) with check (true);

drop policy if exists "tahsilatlar_gr_delete" on public.tahsilatlar_gr;
create policy "tahsilatlar_gr_delete" on public.tahsilatlar_gr for delete using (true);
