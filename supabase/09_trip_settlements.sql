-- ============================================================================
-- Trakex Database — Part 9: Tripex UPI Settlements & Receiver Approval Flow
-- Follows 08_credit_card_cycles_and_bills.sql.
-- ============================================================================

-- 1. Seed a dedicated category for settled Tripex split payments
insert into public.categories (name, color, sort_order)
values ('Tripex', '#6d28d9', 8)
on conflict (lower(name)) do nothing;

create table if not exists public.trip_settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_member_key text not null,
  to_member_key text not null,
  from_user_id uuid references auth.users(id) on delete set null,
  to_user_id uuid references auth.users(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  initiated_at timestamptz not null default pg_catalog.now(),
  approved_at timestamptz,
  payer_tx_id uuid references public.transactions(id) on delete set null,
  receiver_tx_id uuid references public.transactions(id) on delete set null,
  constraint trip_settlements_unique_pair unique (trip_id, from_member_key, to_member_key)
);

-- Ensure columns exist when re-running on an existing database
alter table public.trip_settlements
  add column if not exists payer_tx_id uuid references public.transactions(id) on delete set null,
  add column if not exists receiver_tx_id uuid references public.transactions(id) on delete set null;

create index if not exists idx_trip_settlements_trip_id
  on public.trip_settlements (trip_id);

alter table public.trip_settlements enable row level security;

revoke all on public.trip_settlements from public, anon;
grant select on public.trip_settlements to authenticated;
grant select, insert, update, delete on public.trip_settlements to service_role;

drop policy if exists "Trip members can view settlements" on public.trip_settlements;
create policy "Trip members can view settlements"
  on public.trip_settlements for select to authenticated
  using (
    exists (
      select 1
      from public.trip_members tm
      where tm.trip_id = trip_settlements.trip_id
        and tm.user_id = (select auth.uid())
    )
  );

-- List settlements for a trip (caller must be a member)
create or replace function public.list_trip_settlements(p_trip_id uuid)
returns table (
  id uuid,
  from_member_key text,
  to_member_key text,
  from_user_id uuid,
  to_user_id uuid,
  amount numeric(12,2),
  status text,
  initiated_at timestamptz,
  approved_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    ts.id,
    ts.from_member_key,
    ts.to_member_key,
    ts.from_user_id,
    ts.to_user_id,
    ts.amount,
    ts.status,
    ts.initiated_at,
    ts.approved_at
  from public.trip_settlements ts
  where ts.trip_id = p_trip_id;
$$;

revoke all on function public.list_trip_settlements(uuid) from public, anon;
grant execute on function public.list_trip_settlements(uuid) to authenticated;

-- Payer (User X) initiates settlement when clicking Pay ₹amount
create or replace function public.initiate_trip_settlement(
  p_trip_id uuid,
  p_from_key text,
  p_to_key text,
  p_from_user_id uuid,
  p_to_user_id uuid,
  p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trip_settlements%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = v_uid
  ) then
    raise exception 'You are not a member of this trip.';
  end if;

  if p_from_user_id is not null and p_from_user_id <> v_uid then
    raise exception 'Only the payer can initiate this payment.';
  end if;

  if p_from_key = p_to_key or (p_from_user_id is not null and p_from_user_id = p_to_user_id) then
    raise exception 'Cannot create a payment to yourself.';
  end if;

  if p_to_user_id is not null and not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = p_to_user_id
  ) then
    raise exception 'Receiver is not a member of this trip.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than 0.';
  end if;

  insert into public.trip_settlements (
    trip_id, from_member_key, to_member_key,
    from_user_id, to_user_id, amount, status, initiated_at, approved_at
  )
  values (
    p_trip_id, p_from_key, p_to_key,
    p_from_user_id, p_to_user_id, round(p_amount, 2), 'pending', pg_catalog.now(), null
  )
  on conflict (trip_id, from_member_key, to_member_key) do update
    set amount = round(excluded.amount, 2),
        status = case
          when public.trip_settlements.status = 'approved' then 'approved'
          else 'pending'
        end,
        initiated_at = case
          when public.trip_settlements.status = 'approved' then public.trip_settlements.initiated_at
          else pg_catalog.now()
        end
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'amount', v_row.amount,
    'initiated_at', v_row.initiated_at,
    'approved_at', v_row.approved_at
  );
end;
$$;

revoke all on function public.initiate_trip_settlement(uuid, text, text, uuid, uuid, numeric) from public, anon;
grant execute on function public.initiate_trip_settlement(uuid, text, text, uuid, uuid, numeric) to authenticated;

-- Receiver (User Y) approves payment ->
--  1. Marks split Paid for both users
--  2. Logs an Expense (debit, UPI) in User X's Daily Spends on p_paid_date
--  3. Logs an Income (credit, UPI) in User Y's Daily Spends on p_paid_date
drop function if exists public.approve_trip_settlement(uuid, text, text);
create or replace function public.approve_trip_settlement(
  p_trip_id uuid,
  p_from_key text,
  p_to_key text,
  p_paid_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trip_settlements%rowtype;
  v_trip record;
  v_cat_id uuid;
  v_paid_date date := coalesce(p_paid_date, current_date);
  v_desc text;
  v_payer_tx_id uuid := null;
  v_receiver_tx_id uuid := null;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_row
  from public.trip_settlements ts
  where ts.trip_id = p_trip_id
    and ts.from_member_key = p_from_key
    and ts.to_member_key = p_to_key;

  if not found then
    raise exception 'Payment record not found.';
  end if;

  if v_row.to_user_id is null or v_row.to_user_id <> v_uid then
    raise exception 'Only the receiver can approve this payment.';
  end if;

  -- Prevent duplicate ledger entries if already approved
  if v_row.status = 'approved' then
    return jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'amount', v_row.amount,
      'approved_at', v_row.approved_at,
      'payer_tx_id', v_row.payer_tx_id,
      'receiver_tx_id', v_row.receiver_tx_id
    );
  end if;

  select t.name, t.start_date
    into v_trip
    from public.trips t
   where t.id = p_trip_id;

  select id into v_cat_id
    from public.categories
   where lower(name) = 'tripex'
   limit 1;

  v_desc := pg_catalog.left(
    format(
      'Tripex — %s (%s)',
      coalesce(v_trip.name, 'Trip'),
      pg_catalog.to_char(coalesce(v_trip.start_date, v_paid_date), 'DD Mon YYYY')
    ),
    160
  );

  -- Record Expense (debit via UPI) for payer (User X) on today's paid date
  if v_row.from_user_id is not null then
    insert into public.transactions (
      user_id, category_id, type, amount, description, spent_date, payment_type, card_id
    )
    values (
      v_row.from_user_id, v_cat_id, 'debit', v_row.amount, v_desc, v_paid_date, 'upi', null
    )
    returning id into v_payer_tx_id;
  end if;

  -- Record Income (credit via UPI) for receiver (User Y) on today's paid date
  insert into public.transactions (
    user_id, category_id, type, amount, description, spent_date, payment_type, card_id
  )
  values (
    v_row.to_user_id, v_cat_id, 'credit', v_row.amount, v_desc, v_paid_date, 'upi', null
  )
  returning id into v_receiver_tx_id;

  update public.trip_settlements
     set status = 'approved',
         approved_at = pg_catalog.now(),
         payer_tx_id = v_payer_tx_id,
         receiver_tx_id = v_receiver_tx_id
   where id = v_row.id
   returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'amount', v_row.amount,
    'approved_at', v_row.approved_at,
    'payer_tx_id', v_row.payer_tx_id,
    'receiver_tx_id', v_row.receiver_tx_id
  );
end;
$$;

revoke all on function public.approve_trip_settlement(uuid, text, text, date) from public, anon;
grant execute on function public.approve_trip_settlement(uuid, text, text, date) to authenticated;

-- Receiver (User Y) marks a pending payment as Not Received -> resets to unpaid
create or replace function public.reject_trip_settlement(
  p_trip_id uuid,
  p_from_key text,
  p_to_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trip_settlements%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_row
  from public.trip_settlements ts
  where ts.trip_id = p_trip_id
    and ts.from_member_key = p_from_key
    and ts.to_member_key = p_to_key;

  if not found then
    raise exception 'Payment record not found.';
  end if;

  if v_row.to_user_id is null or v_row.to_user_id <> v_uid then
    raise exception 'Only the receiver can reject this payment.';
  end if;

  if v_row.status = 'approved' then
    raise exception 'Approved payments cannot be rejected.';
  end if;

  delete from public.trip_settlements
   where id = v_row.id
     and status = 'pending';
end;
$$;

revoke all on function public.reject_trip_settlement(uuid, text, text) from public, anon;
grant execute on function public.reject_trip_settlement(uuid, text, text) to authenticated;
