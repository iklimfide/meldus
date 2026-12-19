-- Meldus sipariş fişleri
-- Supabase SQL Editor'da bir kez çalıştırın.

create table if not exists public.siparisler (
  id uuid primary key default gen_random_uuid(),
  siparis_no integer not null,
  tarih date not null,
  bayi text not null,
  cesit text not null,
  teslim_tarihi date not null,
  ekim_tarihi date,
  gun_sayisi integer,
  miktar integer not null,
  fiyat numeric(10, 2),
  ciftci text,
  notlar text,
  kargo boolean not null default false,
  ekildi boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint siparisler_siparis_no_key unique (siparis_no),
  constraint siparisler_siparis_no_check check (siparis_no >= 1),
  constraint siparisler_miktar_check check (miktar > 0),
  constraint siparisler_gun_check check (gun_sayisi is null or gun_sayisi > 0)
);

create index if not exists idx_siparisler_teslim on public.siparisler (teslim_tarihi);
create index if not exists idx_siparisler_bayi on public.siparisler (bayi);
create index if not exists idx_siparisler_cesit on public.siparisler (cesit);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists siparisler_updated_at on public.siparisler;
create trigger siparisler_updated_at
  before update on public.siparisler
  for each row execute function public.set_updated_at();

alter table public.siparisler enable row level security;

drop policy if exists "siparisler_select" on public.siparisler;
create policy "siparisler_select" on public.siparisler for select using (true);

drop policy if exists "siparisler_insert" on public.siparisler;
create policy "siparisler_insert" on public.siparisler for insert with check (true);

drop policy if exists "siparisler_update" on public.siparisler;
create policy "siparisler_update" on public.siparisler for update using (true) with check (true);

drop policy if exists "siparisler_delete" on public.siparisler;
create policy "siparisler_delete" on public.siparisler for delete using (true);
