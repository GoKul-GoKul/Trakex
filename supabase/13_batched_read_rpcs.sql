-- ============================================================================
-- Trakex Database — Part 13: Batched Read RPCs (1-Round-Trip Page Loads)
-- Pure optimization — ZERO breaking / functional changes.
-- Safe and idempotent to run in Supabase SQL Editor.
-- ============================================================================

-- 1. Fetch ALL credit cards + their statement cycles in ONE round-trip
create or replace function public.get_all_cc_cycles(
  p_as_of_date date default current_date
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'card', jsonb_build_object(
          'id', uc.id,
          'bank_name', uc.bank_name,
          'card_name', uc.card_name,
          'card_type', uc.card_type,
          'statement_day', uc.statement_day,
          'due_day', uc.due_day
        ),
        'cycles', coalesce(public.get_cc_card_cycles(uc.id, p_as_of_date)->'cycles', '[]'::jsonb)
      ) order by uc.created_at asc
    ),
    '[]'::jsonb
  )
  from public.user_cards uc
  where uc.user_id = (select auth.uid())
    and uc.card_type = 'credit';
$$;

revoke all on function public.get_all_cc_cycles(date) from public, anon;
grant execute on function public.get_all_cc_cycles(date) to authenticated;

-- 2. Fetch Trip Snapshot + Custom Splits + Settlements in ONE round-trip
create or replace function public.get_trip_detail_bundle(
  p_trip_id uuid,
  p_start_date date default '2000-01-01'::date,
  p_end_date date default '2099-12-31'::date
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'snapshot', public.get_trip_snapshot(p_trip_id, p_start_date, p_end_date),
    'splits', coalesce((
      select jsonb_agg(jsonb_build_object(
        'expense_id', s.expense_id,
        'member_id', s.member_id,
        'amount', s.amount
      ))
      from public.trip_expense_splits s
      where s.trip_id = p_trip_id
    ), '[]'::jsonb),
    'settlements', coalesce((
      select jsonb_agg(to_jsonb(r))
      from public.list_trip_settlements(p_trip_id) r
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.get_trip_detail_bundle(uuid, date, date) from public, anon;
grant execute on function public.get_trip_detail_bundle(uuid, date, date) to authenticated;
