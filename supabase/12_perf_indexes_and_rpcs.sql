-- ============================================================================
-- Trakex Database — Part 12: Performance Indexes & Single-Scan CC Cycles RPC
-- Pure optimization migration — ZERO breaking / functional changes.
-- Safe and idempotent to run in Supabase SQL Editor.
-- ============================================================================

-- 1. Partial composite index for fast Credit Card cycle lookups
create index if not exists idx_transactions_user_card_date
  on public.transactions (card_id, spent_date desc, created_at desc)
  where payment_type = 'card' and card_id is not null;

-- 2. Covering lookup index for bill payment cycle joins
create index if not exists idx_cc_bill_payments_card_cycle_end
  on public.credit_card_bill_payments (card_id, cycle_end);

-- 3. Composite index for Tripex custom split lookups
create index if not exists idx_trip_expense_splits_trip_expense
  on public.trip_expense_splits (trip_id, expense_id);

-- 4. Drop-in optimized rewrite of get_cc_card_cycles (exact same signature & JSON output)
--    Replaces 3xN correlated subqueries per month with ONE single scan of public.transactions.
create or replace function public.get_cc_card_cycles(
  p_card_id uuid,
  p_as_of_date date default current_date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_card public.user_cards%rowtype;
  v_curr_start date;
  v_curr_end date;
  v_earliest date;
  v_first_month date;
  v_last_month date;
  v_cycles jsonb;
begin
  select * into v_card
    from public.user_cards
   where id = p_card_id
     and card_type = 'credit';
  if not found then
    raise exception 'Credit card not found.';
  end if;

  select cycle_start, cycle_end
    into v_curr_start, v_curr_end
    from public.cc_cycle_for_date(p_as_of_date, v_card.statement_day, v_card.due_day);

  select min(t.spent_date) into v_earliest
    from public.transactions t
   where t.card_id = v_card.id
     and t.payment_type = 'card';

  v_last_month := pg_catalog.date_trunc('month', v_curr_end)::date;
  if v_earliest is null then
    v_first_month := (v_last_month - interval '2 months')::date;
  else
    select pg_catalog.date_trunc('month', cycle_end)::date
      into v_first_month
      from public.cc_cycle_for_date(v_earliest, v_card.statement_day, v_card.due_day);
    v_first_month := least(v_first_month, (v_last_month - interval '2 months')::date);
  end if;

  with months as (
    select pg_catalog.generate_series(v_first_month, v_last_month, interval '1 month')::date as m
  ),
  cycle_bounds as (
    select
      cy.cycle_start,
      cy.cycle_end,
      cy.due_date,
      (cy.cycle_end = v_curr_end) as is_current,
      (cy.cycle_end < p_as_of_date) as is_closed
    from months
    cross join lateral public.cc_cycle_for_date(
      public.clamped_month_date(months.m, v_card.statement_day),
      v_card.statement_day,
      v_card.due_day
    ) cy
  ),
  card_txs as (
    -- SINGLE index scan for all transactions across every cycle
    select
      t.id,
      t.type,
      t.amount,
      t.description,
      t.spent_date,
      t.created_at,
      coalesce(c.name, 'Misc') as category_name,
      coalesce(c.color, '#64748b') as category_color
    from public.transactions t
    left join public.categories c on c.id = t.category_id
    where t.card_id = v_card.id
      and t.payment_type = 'card'
      and t.spent_date >= (select min(cycle_start) from cycle_bounds)
      and t.spent_date <= (select max(cycle_end) from cycle_bounds)
  ),
  agg as (
    select
      cb.cycle_start,
      cb.cycle_end,
      cb.due_date,
      cb.is_current,
      cb.is_closed,
      coalesce(
        sum(case when ct.type = 'debit' then ct.amount when ct.type = 'credit' then -ct.amount else 0 end),
        0
      )::numeric(14,2) as net_amount,
      count(ct.id)::int as tx_count,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', ct.id, 'type', ct.type, 'amount', ct.amount,
            'description', ct.description, 'spent_date', ct.spent_date,
            'category_name', ct.category_name,
            'category_color', ct.category_color
          ) order by ct.spent_date desc, ct.created_at desc
        ) filter (where ct.id is not null),
        '[]'::jsonb
      ) as transactions,
      bp.id as payment_id,
      bp.paid_date,
      bp.bill_amount as paid_amount
    from cycle_bounds cb
    left join card_txs ct
      on ct.spent_date >= cb.cycle_start and ct.spent_date <= cb.cycle_end
    left join public.credit_card_bill_payments bp
      on bp.card_id = v_card.id and bp.cycle_end = cb.cycle_end
    group by cb.cycle_start, cb.cycle_end, cb.due_date, cb.is_current, cb.is_closed, bp.id, bp.paid_date, bp.bill_amount
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'cycle_start', cycle_start,
    'cycle_end', cycle_end,
    'due_date', due_date,
    'is_current', is_current,
    'is_closed', is_closed,
    'is_paid', (payment_id is not null),
    'paid_date', paid_date,
    'paid_amount', paid_amount,
    'net_amount', net_amount,
    'tx_count', tx_count,
    'transactions', transactions
  ) order by cycle_end desc), '[]'::jsonb)
    into v_cycles
    from agg;

  return jsonb_build_object(
    'card', jsonb_build_object(
      'id', v_card.id,
      'bank_name', v_card.bank_name,
      'card_name', v_card.card_name,
      'statement_day', v_card.statement_day,
      'due_day', v_card.due_day
    ),
    'cycles', v_cycles
  );
end;
$$;

revoke all on function public.get_cc_card_cycles(uuid, date) from public, anon;
grant execute on function public.get_cc_card_cycles(uuid, date) to authenticated;

-- 5. Analyze updated tables so Postgres query planner uses the new indexes immediately
analyze public.transactions;
analyze public.credit_card_bill_payments;
analyze public.trip_expense_splits;
