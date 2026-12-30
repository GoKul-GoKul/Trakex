-- ============================================================================
-- Trakex Database — Part 4: My Accounts (Encrypted UPI ID & User Cards)
-- Follows 03_user_profile_and_tripex.sql.
-- Note: city & preferred_currency are no longer used in the My Account UI.
-- ============================================================================

-- 1. Encrypted UPI ID store (service_role ONLY — browser never sees ciphertext)
--    Encryption/decryption uses AES-256-GCM with per-record random 96-bit IV
--    and user_id-bound AAD inside supabase/functions/my-account/index.ts.
create table if not exists public.user_upi_details (
  user_id uuid primary key references auth.users(id) on delete cascade,
  upi_id_encrypted text not null,
  upi_masked text not null check (pg_catalog.length(upi_masked) between 3 and 160),
  key_version smallint not null default 1 check (key_version >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.user_upi_details enable row level security;

-- Lock down completely from public, anon, and authenticated browser clients.
-- Only the authenticated my-account Edge Function (service_role) may read/write.
revoke all on public.user_upi_details from public, anon, authenticated;
grant select, insert, update, delete on public.user_upi_details to service_role;

drop trigger if exists trg_user_upi_details_updated_at on public.user_upi_details;
create trigger trg_user_upi_details_updated_at
  before update on public.user_upi_details
  for each row execute function private.set_updated_at();

-- 2. User Cards (nickname & bank ONLY — never store card numbers, expiry, or CVV)
create table if not exists public.user_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bank_name text not null check (pg_catalog.length(pg_catalog.btrim(bank_name)) between 2 and 120),
  card_name text not null check (pg_catalog.length(pg_catalog.btrim(card_name)) between 1 and 80),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_user_cards_user_created
  on public.user_cards (user_id, created_at desc);

alter table public.user_cards enable row level security;

revoke all on public.user_cards from public, anon;
grant select, insert, update, delete on public.user_cards to authenticated;
grant select, insert, update, delete on public.user_cards to service_role;

drop policy if exists "Users can view own cards" on public.user_cards;
create policy "Users can view own cards"
  on public.user_cards for select to authenticated
  using ( (select auth.uid()) = user_id );

drop policy if exists "Users can insert own cards" on public.user_cards;
create policy "Users can insert own cards"
  on public.user_cards for insert to authenticated
  with check ( (select auth.uid()) = user_id );

drop policy if exists "Users can update own cards" on public.user_cards;
create policy "Users can update own cards"
  on public.user_cards for update to authenticated
  using ( (select auth.uid()) = user_id )
  with check ( (select auth.uid()) = user_id );

drop policy if exists "Users can delete own cards" on public.user_cards;
create policy "Users can delete own cards"
  on public.user_cards for delete to authenticated
  using ( (select auth.uid()) = user_id );

drop trigger if exists trg_user_cards_updated_at on public.user_cards;
create trigger trg_user_cards_updated_at
  before update on public.user_cards
  for each row execute function private.set_updated_at();
