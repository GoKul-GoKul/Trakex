-- ============================================================================
-- Trakex Database — Part 1: User IDs & Encrypted Passwords
-- ============================================================================
-- Run this SQL once in your Supabase Dashboard → SQL Editor → New query.
--
-- How your "two separate database files" map to Supabase (PostgreSQL):
--   1. Accounts / IDs & Passwords  →  auth.users (built-in, bcrypt-hashed passwords!)
--                                     + public.user_accounts (this table, linked to auth.users)
--   2. Expenses                    →  public.expenses (we will create this in the NEXT task)
--
-- Why we do NOT store raw passwords in public.user_accounts:
--   Supabase Auth automatically stores every password securely hashed (bcrypt)
--   inside the protected `auth.users` table. Nobody—not even you or a leaked
--   public key—can read plaintext passwords back.
-- ============================================================================

create table if not exists public.user_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security so users can ONLY see/edit their own account record
alter table public.user_accounts enable row level security;

create policy "Users can view their own account"
  on public.user_accounts
  for select
  using (auth.uid() = id);

create policy "Users can update their own account"
  on public.user_accounts
  for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Automatically keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_user_accounts_updated_at on public.user_accounts;
create trigger trg_user_accounts_updated_at
  before update on public.user_accounts
  for each row execute function public.set_updated_at();

-- Automatically create a row in public.user_accounts whenever someone signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_accounts (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
