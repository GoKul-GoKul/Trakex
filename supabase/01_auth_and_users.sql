-- ============================================================================
-- Trakex Database — Part 1: User IDs, Usernames & Encrypted Passwords
-- Optimized: dropped redundant display_name; case-insensitive unique email & username.
-- ============================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.user_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  username text not null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create unique index if not exists idx_user_accounts_email_lower
  on public.user_accounts (lower(email));

create unique index if not exists idx_user_accounts_username_lower
  on public.user_accounts (lower(username));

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
  v_email text;
begin
  v_email := lower(pg_catalog.btrim(new.email));
  v_username := coalesce(
    nullif(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', '')), ''),
    split_part(v_email, '@', 1)
  );

  insert into public.user_accounts (id, email, username)
  values (new.id, v_email, v_username)
  on conflict (id) do update
    set username = coalesce(excluded.username, public.user_accounts.username),
        email = excluded.email;
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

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
