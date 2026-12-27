-- ============================================================================
-- Trakex Database — Part 1: User IDs, Usernames & Encrypted Passwords
-- ============================================================================
-- How your "two separate database files" map to Supabase (PostgreSQL):
--   1. Accounts / IDs & Passwords  →  auth.users (built-in, bcrypt-hashed passwords!)
--                                     + public.user_accounts (this table, linked to auth.users)
--   2. Expenses                    →  public.expenses (to be added in the next task)
--
-- Security notes:
--   - Raw passwords are NEVER stored in public.user_accounts or GitHub.
--   - Trigger functions live in the non-exposed `private` schema.
--   - RLS restricts every authenticated user to reading/updating ONLY their own row.
--   - public.resolve_login_email() performs a single exact-match lookup so users
--     can sign in using their username + password.
-- ============================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.user_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  username text,
  display_name text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create unique index if not exists idx_user_accounts_username_lower
  on public.user_accounts (lower(username))
  where username is not null;

alter table public.user_accounts enable row level security;

revoke all on public.user_accounts from public, anon;
grant select, update on public.user_accounts to authenticated;
grant select, insert, update, delete on public.user_accounts to service_role;

drop policy if exists "Users can view their own account" on public.user_accounts;
create policy "Users can view their own account"
  on public.user_accounts
  for select
  to authenticated
  using ( (select auth.uid()) = id );

drop policy if exists "Users can update their own account" on public.user_accounts;
create policy "Users can update their own account"
  on public.user_accounts
  for update
  to authenticated
  using ( (select auth.uid()) = id )
  with check ( (select auth.uid()) = id );

create or replace function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_user_accounts_updated_at on public.user_accounts;
create trigger trg_user_accounts_updated_at
  before update on public.user_accounts
  for each row execute function private.set_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
begin
  v_username := nullif(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');

  insert into public.user_accounts (id, email, username, display_name)
  values (new.id, new.email, v_username, v_username)
  on conflict (id) do update
    set username = coalesce(excluded.username, public.user_accounts.username),
        display_name = coalesce(excluded.display_name, public.user_accounts.display_name);
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Exact-match username → email lookup for Username + Password sign-in
create or replace function public.resolve_login_email(p_username text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_email text;
begin
  v_clean := pg_catalog.btrim(coalesce(p_username, ''));
  if pg_catalog.length(v_clean) < 2 or pg_catalog.length(v_clean) > 30 then
    return null;
  end if;

  select ua.email
    into v_email
    from public.user_accounts ua
   where lower(ua.username) = lower(v_clean)
   limit 1;

  return v_email;
end;
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

insert into public.user_accounts (id, email)
select id, email from auth.users
on conflict (id) do nothing;
