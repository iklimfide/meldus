-- Cari kartları (mal teslim fişi müşteri listesi)
-- Supabase SQL Editor’da bir kez çalıştırın.

create table if not exists public.cariler (
  id uuid primary key default gen_random_uuid(),
  unvan text not null,
  unvan_norm text not null,
  tel text,
  vd text,
  vkn text,
  adres text,
  ilce text,
  il text,
  hesap_kodu text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint cariler_unvan_norm_key unique (unvan_norm)
);

create index if not exists idx_cariler_unvan_norm on public.cariler (unvan_norm);
create index if not exists idx_cariler_unvan on public.cariler (unvan);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists cariler_updated_at on public.cariler;
create trigger cariler_updated_at
  before update on public.cariler
  for each row execute function public.set_updated_at();

alter table public.cariler enable row level security;

drop policy if exists "cariler_select" on public.cariler;
create policy "cariler_select" on public.cariler for select using (true);

drop policy if exists "cariler_insert" on public.cariler;
create policy "cariler_insert" on public.cariler for insert with check (true);

drop policy if exists "cariler_update" on public.cariler;
create policy "cariler_update" on public.cariler for update using (true) with check (true);

drop policy if exists "cariler_delete" on public.cariler;
create policy "cariler_delete" on public.cariler for delete using (true);
