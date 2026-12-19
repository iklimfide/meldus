-- Satışı iptal edilen ekildi sipariş Silinenler'e gider.
-- Supabase SQL Editor'da bir kez çalıştırın.

alter table public.siparisler
  add column if not exists deleted_at timestamptz;

create index if not exists idx_siparisler_deleted_at
  on public.siparisler (deleted_at)
  where deleted_at is not null;

alter table public.satislar
  add column if not exists siparis_id uuid references public.siparisler(id) on delete set null;

create index if not exists idx_satislar_siparis_id
  on public.satislar (siparis_id)
  where siparis_id is not null;
