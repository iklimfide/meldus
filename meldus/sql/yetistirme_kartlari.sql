-- Meldus: marul yetiştirme kartları (haftalık gün)
-- FŞ ile başlayan eski stok kodları yok.
-- Hafta 1 = 1–7 Ocak. 52 hafta = 364 gün.
-- Kalan gün(ler) 53. haftadadır: 31 Aralık; artık yılda 30–31 Aralık.
-- Supabase SQL Editor'da bir kez çalıştırın.

create table if not exists public.yetistirme_kartlari (
  id uuid primary key default gen_random_uuid(),
  cesit text not null,
  ad text not null,
  gunler smallint[] not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint yetistirme_kartlari_cesit_key unique (cesit),
  constraint yetistirme_kartlari_gunler_len check (coalesce(array_length(gunler, 1), 0) = 53)
);

create index if not exists idx_yetistirme_kartlari_cesit on public.yetistirme_kartlari (cesit);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists yetistirme_kartlari_updated_at on public.yetistirme_kartlari;
create trigger yetistirme_kartlari_updated_at
  before update on public.yetistirme_kartlari
  for each row execute function public.set_updated_at();

alter table public.yetistirme_kartlari enable row level security;

drop policy if exists "yetistirme_kartlari_select" on public.yetistirme_kartlari;
create policy "yetistirme_kartlari_select" on public.yetistirme_kartlari for select using (true);

drop policy if exists "yetistirme_kartlari_insert" on public.yetistirme_kartlari;
create policy "yetistirme_kartlari_insert" on public.yetistirme_kartlari for insert with check (true);

drop policy if exists "yetistirme_kartlari_update" on public.yetistirme_kartlari;
create policy "yetistirme_kartlari_update" on public.yetistirme_kartlari for update using (true) with check (true);

drop policy if exists "yetistirme_kartlari_delete" on public.yetistirme_kartlari;
create policy "yetistirme_kartlari_delete" on public.yetistirme_kartlari for delete using (true);

insert into public.yetistirme_kartlari (cesit, ad, gunler) values
(
  'KANARYOLE',
  'KANARYOLE MARUL FİDESİ 300',
  array[32,32,32,32,32,31,31,30,30,30,30,30,28,28,28,28,28,26,26,26,25,25,24,24,24,24,23,25,25,25,25,25,25,25,25,25,25,25,25,25,28,28,28,28,28,28,30,30,30,32,32,32,32]::smallint[]
),
(
  'PRESİDENTİAL',
  'PRESİDENTİAL MARUL FİDESİ 300',
  array[33,33,33,33,33,33,33,33,30,30,30,30,30,30,30,30,30,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30,33,33,33,33,33,33,33]::smallint[]
),
(
  'COSPİRİNA',
  'COSPİRİNA MARUL FİDESİ 300',
  array[33,33,33,33,33,33,33,33,30,30,30,30,30,30,30,30,30,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30,33,33,33,33,33,33,33]::smallint[]
),
(
  'VERNALİA',
  'VERNALİA MARUL FİDESİ 300',
  array[35,35,35,35,35,35,35,35,32,32,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,31,31,32,32,32,33,33,35,35,35,35,35,35]::smallint[]
)
on conflict (cesit) do update set
  ad = excluded.ad,
  gunler = excluded.gunler,
  updated_at = now();
