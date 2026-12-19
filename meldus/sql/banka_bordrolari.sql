-- Bankaya gönderilen çek/senet tevdi bordroları (Ziraat01, Garanti01, …)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.banka_bordrolari (
  banka text not null,
  sira integer not null,
  tarih text,
  saat text,
  dosya_adi text,
  kime text,
  adet integer,
  tutar numeric(14,2),
  durum text not null default 'HAZIR',
  payload jsonb not null,
  updated_at timestamptz default now(),
  primary key (banka, sira)
);

create index if not exists idx_banka_bordrolari_tarih on public.banka_bordrolari (tarih);
create index if not exists idx_banka_bordrolari_updated on public.banka_bordrolari (updated_at desc);

alter table public.banka_bordrolari enable row level security;

drop policy if exists "banka_bordrolari_select" on public.banka_bordrolari;
create policy "banka_bordrolari_select" on public.banka_bordrolari for select using (true);

drop policy if exists "banka_bordrolari_insert" on public.banka_bordrolari;
create policy "banka_bordrolari_insert" on public.banka_bordrolari for insert with check (true);

drop policy if exists "banka_bordrolari_update" on public.banka_bordrolari;
create policy "banka_bordrolari_update" on public.banka_bordrolari for update using (true) with check (true);

drop policy if exists "banka_bordrolari_delete" on public.banka_bordrolari;
create policy "banka_bordrolari_delete" on public.banka_bordrolari for delete using (true);
