-- ============================================================================
-- Trakex Database — Part 5: Strict Username Rules, Safe Availability Check
-- & Display Name Helper (Full Name fallback to Username)
-- ============================================================================

-- 1. Enforce alphanumeric, no-space, 3-30 char usernames at the DB level.
--    Uses NOT VALID so any legacy accounts are not broken while every new
--    INSERT/UPDATE is strictly checked.
alter table public.user_accounts
  drop constraint if exists user_accounts_username_format;
alter table public.user_accounts
  add constraint user_accounts_username_format
  check (username ~ '^[A-Za-z0-9]{3,30}$')
  not valid;

-- 2. Privacy-safe username availability check (returns boolean only — never leaks email)
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
      from public.user_accounts ua
     where lower(ua.username) = lower(p_username)
  );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- 3. Strict username check inside signup trigger (normalizes only when needed,
--    rejects spaces or symbols for new signups with explicit metadata).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw_username text;
  v_username text;
  v_email text;
begin
  v_email := lower(pg_catalog.btrim(new.email));
  v_raw_username := new.raw_user_meta_data ->> 'username';

  if v_raw_username is not null and pg_catalog.length(v_raw_username) > 0 then
    if v_raw_username !~ '^[A-Za-z0-9]{3,30}$' then
      raise exception 'Username must be 3 to 30 characters using only letters and numbers, with no spaces.';
    end if;
    v_username := v_raw_username;
  else
    v_username := pg_catalog.regexp_replace(split_part(v_email, '@', 1), '[^A-Za-z0-9]', '', 'g');
    if pg_catalog.length(v_username) < 3 then
      v_username := pg_catalog.rpad(coalesce(nullif(v_username, ''), 'user'), 3, '0');
    end if;
    v_username := pg_catalog.left(v_username, 30);
  end if;

  insert into public.user_accounts (id, email, username)
  values (new.id, v_email, v_username)
  on conflict (id) do update
    set username = excluded.username,
        email = excluded.email;
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

-- 4. Safe display-name resolver for Tripex / shared views.
--    Returns ONLY id + display_name (Full Name if set, else Username).
--    Never exposes email, phone, DOB, UPI, or other private fields.
create or replace function public.get_display_names(p_user_ids uuid[])
returns table (id uuid, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    ua.id,
    coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username) as display_name
  from public.user_accounts ua
  where ua.id = any(p_user_ids);
$$;

revoke all on function public.get_display_names(uuid[]) from public, anon;
grant execute on function public.get_display_names(uuid[]) to authenticated;
