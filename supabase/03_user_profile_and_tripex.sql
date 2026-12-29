-- ============================================================================
-- Trakex Database — Part 3: User Profile Details & Tripex (Group Trips)
-- Strictly private per trip member via RLS + single-round-trip RPCs.
-- ============================================================================

alter table public.user_accounts
  add column if not exists full_name text,
  add column if not exists phone text,
  add column if not exists city text,
  add column if not exists date_of_birth date,
  add column if not exists bio text,
  add column if not exists preferred_currency text not null default 'INR';

alter table public.user_accounts
  drop constraint if exists user_accounts_bio_len;
alter table public.user_accounts
  add constraint user_accounts_bio_len check (bio is null or pg_catalog.length(bio) <= 160);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 80),
  start_date date not null default current_date,
  end_date date,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint trips_valid_dates check (end_date is null or end_date >= start_date)
);

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default pg_catalog.now(),
  primary key (trip_id, user_id)
);

create index if not exists idx_trips_created_by on public.trips (created_by);
create index if not exists idx_trip_members_user_id on public.trip_members (user_id, trip_id);

create table if not exists public.trip_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  paid_by uuid not null references auth.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  description text not null check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 160),
  spent_date date not null default current_date,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_trip_expenses_trip_date on public.trip_expenses (trip_id, spent_date desc, created_at desc);
create index if not exists idx_trip_expenses_paid_by on public.trip_expenses (paid_by);
create index if not exists idx_trip_expenses_category_id on public.trip_expenses (category_id) where category_id is not null;

-- Full DDL matches live migration `add_user_profile_and_tripex` in Supabase.
