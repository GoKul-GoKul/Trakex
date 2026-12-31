-- ============================================================================
-- Trakex Database — Part 10: Trip Owner Delete & Member Edit Permissions
--   • Owner who created the trip (created_by = auth.uid()) ONLY can DELETE
--   • Both Owner and Trip Members can EDIT (UPDATE) the trip
-- ============================================================================

alter table public.trips enable row level security;

-- 1. Remove any older UPDATE / DELETE policies on public.trips so no stale
--    permissive policy bypasses the owner-only delete rule.
do $$
declare
  pol record;
begin
  for pol in
    select policyname
      from pg_policies
     where schemaname = 'public'
       and tablename = 'trips'
       and cmd in ('UPDATE', 'DELETE')
  loop
    execute format('drop policy if exists %I on public.trips', pol.policyname);
  end loop;
end $$;

-- 2. DELETE: Owner (creator) ONLY
create policy "trips_delete_owner_only"
  on public.trips
  for delete
  to authenticated
  using (created_by = auth.uid());

-- 3. UPDATE: Owner AND any registered member of the trip
create policy "trips_update_owner_and_members"
  on public.trips
  for update
  to authenticated
  using (
    created_by = auth.uid()
    or exists (
      select 1
        from public.trip_members tm
       where tm.trip_id = trips.id
         and tm.user_id = auth.uid()
    )
  )
  with check (
    created_by = auth.uid()
    or exists (
      select 1
        from public.trip_members tm
       where tm.trip_id = trips.id
         and tm.user_id = auth.uid()
    )
  );

-- 4. Verify active policies on public.trips
select policyname, cmd, qual, with_check
  from pg_policies
 where schemaname = 'public'
   and tablename = 'trips'
 order by cmd, policyname;
