-- Sipariş ekildi işareti. Supabase SQL Editor'da bir kez çalıştırın.
-- Sipariş listede durur; ekim uyarılarından düşer.

alter table public.siparisler
  add column if not exists ekildi boolean not null default false;
