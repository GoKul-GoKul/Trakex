-- ============================================================================
-- Trakex Database — Part 11: Custom Splits for Tripex Expenses
-- Adds split_type ('equal' | 'custom') to trip_expenses and a dedicated
-- trip_expense_splits table so per-member custom amounts persist cleanly.
-- ============================================================================

alter table public.trip_expenses
  add column if not exists split_type text not null default 'equal'
  check (split_type in ('equal', 'custom'));

create table if not exists public.trip_expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.trip_expenses(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  amount numeric(12, 2) not null check (amount >= 0),
  created_at timestamptz not null default pg_catalog.now(),
  unique (expense_id, member_id)
);

create index if not exists idx_trip_expense_splits_trip on public.trip_expense_splits (trip_id);
create index if not exists idx_trip_expense_splits_expense on public.trip_expense_splits (expense_id);

alter table public.trip_expense_splits enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'trip_expense_splits'
  loop
    execute format('drop policy if exists %I on public.trip_expense_splits', pol.policyname);
  end loop;
end $$;

create policy "trip_splits_select_members"
  on public.trip_expense_splits
  for select
  to authenticated
  using (
    exists (
      select 1 from public.trip_members tm
       where tm.trip_id = trip_expense_splits.trip_id
         and tm.user_id = auth.uid()
    )
  );

create policy "trip_splits_write_members"
  on public.trip_expense_splits
  for all
  to authenticated
  using (
    exists (
      select 1 from public.trip_members tm
       where tm.trip_id = trip_expense_splits.trip_id
         and tm.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.trip_members tm
       where tm.trip_id = trip_expense_splits.trip_id
         and tm.user_id = auth.uid()
    )
  );

grant select, insert, update, delete on table public.trip_expense_splits to authenticated;
grant all on table public.trip_expense_splits to service_role;
