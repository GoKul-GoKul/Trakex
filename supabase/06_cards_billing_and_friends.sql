-- ============================================================================
-- Trakex Database — Part 6: Card Type (Credit/Debit) + Billing Dates
--                          & Friends / Connections for Tripex
-- ============================================================================

-- 1. Enhance public.user_cards with Credit/Debit type & monthly billing dates
alter table public.user_cards
  add column if not exists card_type text not null default 'debit',
  add column if not exists statement_day smallint,
  add column if not exists due_day smallint;

alter table public.user_cards
  drop constraint if exists user_cards_type_check;
alter table public.user_cards
  add constraint user_cards_type_check
  check (card_type in ('debit', 'credit'));

alter table public.user_cards
  drop constraint if exists user_cards_billing_days_check;
alter table public.user_cards
  add constraint user_cards_billing_days_check
  check (
    (card_type = 'debit' and statement_day is null and due_day is null)
    or (
      card_type = 'credit'
      and statement_day between 1 and 31
      and due_day between 1 and 31
    )
  );

-- 2. Friends / Connections table (per-user private friend list)
create table if not exists public.user_friends (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, friend_id),
  constraint user_friends_no_self check (user_id <> friend_id)
);

create index if not exists idx_user_friends_user_id
  on public.user_friends (user_id);

alter table public.user_friends enable row level security;

revoke all on public.user_friends from public, anon;
grant select, insert, delete on public.user_friends to authenticated;
grant select, insert, update, delete on public.user_friends to service_role;

drop policy if exists "Users can view own friends" on public.user_friends;
create policy "Users can view own friends"
  on public.user_friends for select to authenticated
  using ( (select auth.uid()) = user_id );

drop policy if exists "Users can add own friends" on public.user_friends;
create policy "Users can add own friends"
  on public.user_friends for insert to authenticated
  with check ( (select auth.uid()) = user_id and user_id <> friend_id );

drop policy if exists "Users can remove own friends" on public.user_friends;
create policy "Users can remove own friends"
  on public.user_friends for delete to authenticated
  using ( (select auth.uid()) = user_id );

-- 3. Privacy-safe user search:
--    - Username / Full Name: partial case-insensitive match (escaped wildcards)
--    - Email / Mobile Number: exact / 10-digit normalized match
--    Returns ONLY id, display_name, username, and is_friend (never leaks raw email/phone)
create or replace function public.search_user_for_friend(p_query text)
returns table (
  id uuid,
  display_name text,
  username text,
  is_friend boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clean text;
  v_escaped text;
  v_digits text;
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  v_clean := pg_catalog.btrim(coalesce(p_query, ''));
  if pg_catalog.length(v_clean) < 2 then
    return;
  end if;

  v_escaped := pg_catalog.regexp_replace(v_clean, '([%_\\])', '\\\1', 'g');
  v_digits := pg_catalog.regexp_replace(v_clean, '\D', '', 'g');

  return query
  select
    ua.id,
    coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username) as display_name,
    ua.username,
    exists (
      select 1
        from public.user_friends uf
       where uf.user_id = v_uid
         and uf.friend_id = ua.id
    ) as is_friend
  from public.user_accounts ua
  where ua.id <> v_uid
    and (
      ua.username ilike '%' || v_escaped || '%' escape '\'
      or coalesce(ua.full_name, '') ilike '%' || v_escaped || '%' escape '\'
      or lower(ua.email) = lower(v_clean)
      or (
        pg_catalog.length(v_digits) >= 7
        and ua.phone is not null
        and (
          pg_catalog.regexp_replace(ua.phone, '\D', '', 'g') = v_digits
          or (
            pg_catalog.length(v_digits) = 10
            and pg_catalog.right(pg_catalog.regexp_replace(ua.phone, '\D', '', 'g'), 10) = v_digits
          )
        )
      )
    )
  order by
    case
      when lower(ua.username) = lower(v_clean) then 0
      when ua.username ilike v_escaped || '%' escape '\' then 1
      else 2
    end,
    lower(coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username)) asc
  limit 15;
end;
$$;

revoke all on function public.search_user_for_friend(text) from public, anon;
grant execute on function public.search_user_for_friend(text) to authenticated;

-- 4. List caller's friends (used by My Account & Tripex user selection)
create or replace function public.list_my_friends()
returns table (
  id uuid,
  display_name text,
  username text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    ua.id,
    coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username) as display_name,
    ua.username,
    uf.created_at
  from public.user_friends uf
  join public.user_accounts ua on ua.id = uf.friend_id
  where uf.user_id = auth.uid()
  order by lower(coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username)) asc;
$$;

revoke all on function public.list_my_friends() from public, anon;
grant execute on function public.list_my_friends() to authenticated;

-- 5. Add / Remove Friend helpers
create or replace function public.add_friend(p_friend_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_row record;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;
  if p_friend_id is null or p_friend_id = v_uid then
    raise exception 'Cannot add yourself as a friend.';
  end if;

  select
    ua.id,
    coalesce(nullif(pg_catalog.btrim(ua.full_name), ''), ua.username) as display_name,
    ua.username
  into v_row
  from public.user_accounts ua
  where ua.id = p_friend_id;

  if not found then
    raise exception 'User not found.';
  end if;

  insert into public.user_friends (user_id, friend_id)
  values (v_uid, p_friend_id)
  on conflict (user_id, friend_id) do nothing;

  return jsonb_build_object(
    'id', v_row.id,
    'display_name', v_row.display_name,
    'username', v_row.username
  );
end;
$$;

revoke all on function public.add_friend(uuid) from public, anon;
grant execute on function public.add_friend(uuid) to authenticated;

create or replace function public.remove_friend(p_friend_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.user_friends
   where user_id = auth.uid()
     and friend_id = p_friend_id;
$$;

revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;
