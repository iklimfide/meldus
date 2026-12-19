-- Müşteri çekleri listesi
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.musteri_cekleri (
  id bigserial primary key,
  sira integer not null default 0,
  durum text not null default '',
  kime text not null default '',
  banka text not null default '',
  sube text not null default '',
  aylar text not null default '',
  cek_no text not null default '',
  vade text not null default '',
  miktar numeric(14,2) not null default 0,
  kimden text not null default '',
  kesideci text not null default '',
  tahsil text not null default '',
  vade_gun_eski text not null default '',
  notlar text not null default '',
  vade_gun integer,
  source text not null default '',
  updated_at timestamptz default now()
);

create index if not exists idx_musteri_cekleri_durum on public.musteri_cekleri (durum);
create index if not exists idx_musteri_cekleri_banka on public.musteri_cekleri (banka);
create index if not exists idx_musteri_cekleri_vade on public.musteri_cekleri (vade);
create index if not exists idx_musteri_cekleri_sira on public.musteri_cekleri (sira);

alter table public.musteri_cekleri enable row level security;

drop policy if exists "musteri_cekleri_select" on public.musteri_cekleri;
create policy "musteri_cekleri_select" on public.musteri_cekleri for select using (true);

drop policy if exists "musteri_cekleri_insert" on public.musteri_cekleri;
create policy "musteri_cekleri_insert" on public.musteri_cekleri for insert with check (true);

drop policy if exists "musteri_cekleri_update" on public.musteri_cekleri;
create policy "musteri_cekleri_update" on public.musteri_cekleri for update using (true) with check (true);

drop policy if exists "musteri_cekleri_delete" on public.musteri_cekleri;
create policy "musteri_cekleri_delete" on public.musteri_cekleri for delete using (true);
