-- ============================================================================
-- Trakex Database — Part 8: Credit Card Statement Cycles, Bill Closure &
--                          Cash-Basis Income / Expense / CC Spends Model
-- Follows 07_payment_type_and_card.sql.
-- ============================================================================

-- 1. Seed a dedicated category for paid credit card bills
insert into public.categories (name, color, sort_order)
values ('Credit Card Bill', '#0284c7', 7)
on conflict (lower(name)) do nothing;

-- 2. Track paid credit card statement bills (prevents double-paying a cycle)
create table if not exists public.credit_card_bill_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id uuid not null references public.user_cards(id) on delete cascade,
  cycle_start date not null,
  cycle_end date not null,
  bill_amount numeric(14, 2) not null check (bill_amount > 0),
  paid_date date not null default current_date,
  transaction_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint cc_bill_unique_cycle unique (user_id, card_id, cycle_end),
  constraint cc_bill_valid_dates check (cycle_end >= cycle_start)
);

create index if not exists idx_cc_bill_payments_user_card
  on public.credit_card_bill_payments (user_id, card_id, cycle_end desc);

alter table public.credit_card_bill_payments enable row level security;

revoke all on public.credit_card_bill_payments from public, anon;
grant select, insert, delete on public.credit_card_bill_payments to authenticated;
grant select, insert, update, delete on public.credit_card_bill_payments to service_role;

drop policy if exists "Users can view own cc bill payments" on public.credit_card_bill_payments;
create policy "Users can view own cc bill payments"
  on public.credit_card_bill_payments for select to authenticated
  using ( (select auth.uid()) = user_id );

drop policy if exists "Users can insert own cc bill payments" on public.credit_card_bill_payments;
create policy "Users can insert own cc bill payments"
  on public.credit_card_bill_payments for insert to authenticated
  with check ( (select auth.uid()) = user_id );

drop policy if exists "Users can delete own cc bill payments" on public.credit_card_bill_payments;
create policy "Users can delete own cc bill payments"
  on public.credit_card_bill_payments for delete to authenticated
  using ( (select auth.uid()) = user_id );

-- 3. Pure immutable date helper: clamp billing day (1..31) to last day of month
--    (Placed in public so security-invoker RPCs can call it while `private` stays locked.)
drop function if exists private.cc_cycle_for_date(date, smallint, smallint);
drop function if exists private.clamped_month_date(date, smallint);

create or replace function public.clamped_month_date(p_month_start date, p_day smallint)
returns date
language sql
immutable
set search_path = ''
as $$
  select (
    pg_catalog.date_trunc('month', p_month_start)::date
    + (
      least(
        greatest(p_day::int, 1),
        extract(day from (pg_catalog.date_trunc('month', p_month_start) + interval '1 month - 1 day'))::int
      ) - 1
    )
  )::date;
$$;

revoke all on function public.clamped_month_date(date, smallint) from public, anon;
grant execute on function public.clamped_month_date(date, smallint) to authenticated;

-- 4. Pure immutable helper: compute statement cycle (start, end, due_date) containing p_ref_date
create or replace function public.cc_cycle_for_date(
  p_ref_date date,
  p_statement_day smallint,
  p_due_day smallint
)
returns table (cycle_start date, cycle_end date, due_date date)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_this_month date := pg_catalog.date_trunc('month', p_ref_date)::date;
  v_this_stmt date := public.clamped_month_date(v_this_month, p_statement_day);
  v_end_month date;
  v_start date;
  v_end date;
  v_due_month date;
begin
  if p_ref_date <= v_this_stmt then
    v_end := v_this_stmt;
    v_end_month := v_this_month;
    v_start := public.clamped_month_date((v_this_month - interval '1 month')::date, p_statement_day) + 1;
  else
    v_end_month := (v_this_month + interval '1 month')::date;
    v_end := public.clamped_month_date(v_end_month, p_statement_day);
    v_start := v_this_stmt + 1;
  end if;

  if p_due_day > p_statement_day then
    v_due_month := v_end_month;
  else
    v_due_month := (v_end_month + interval '1 month')::date;
  end if;

  cycle_start := v_start;
  cycle_end := v_end;
  due_date := public.clamped_month_date(v_due_month, p_due_day);
  return next;
end;
$$;

revoke all on function public.cc_cycle_for_date(date, smallint, smallint) from public, anon;
grant execute on function public.cc_cycle_for_date(date, smallint, smallint) to authenticated;

-- 5. Updated snapshot RPC:
--    - Income  = credit entries (excluding credit-card refunds)
--    - Expense = Cash / UPI / Debit Card debits (includes paid CC bills logged as UPI!)
--    - CC Spends = sum of CURRENT open statement cycle net spend across all Credit Cards
drop function if exists public.get_trakex_snapshot(date, date);
create or replace function public.get_trakex_snapshot(
  p_start_date date,
  p_end_date date,
  p_as_of_date date default current_date
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with filtered as (
  select
    t.id, t.type, t.amount, t.description, t.spent_date, t.created_at, t.category_id,
    t.payment_type, t.card_id,
    uc.card_name,
    uc.bank_name,
    uc.card_type,
    (t.payment_type = 'card' and coalesce(uc.card_type, '') = 'credit') as is_credit_card,
    coalesce(c.name, 'Misc') as category_name,
    coalesce(c.color, '#64748b') as category_color
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  left join public.user_cards uc on uc.id = t.card_id
  where t.spent_date >= p_start_date and t.spent_date <= p_end_date
),
cash_filtered as (
  select * from filtered where not is_credit_card
),
cc_current as (
  select
    uc.id as card_id,
    uc.card_name,
    uc.bank_name,
    uc.statement_day,
    uc.due_day,
    cy.cycle_start,
    cy.cycle_end,
    cy.due_date,
    coalesce((
      select
        coalesce(sum(t.amount) filter (where t.type = 'debit'), 0)
        - coalesce(sum(t.amount) filter (where t.type = 'credit'), 0)
      from public.transactions t
      where t.card_id = uc.id
        and t.payment_type = 'card'
        and t.spent_date >= cy.cycle_start
        and t.spent_date <= cy.cycle_end
    ), 0)::numeric(14,2) as current_amount,
    pcy.cycle_start as prev_cycle_start,
    pcy.cycle_end as prev_cycle_end,
    pcy.due_date as prev_due_date,
    coalesce((
      select
        coalesce(sum(t.amount) filter (where t.type = 'debit'), 0)
        - coalesce(sum(t.amount) filter (where t.type = 'credit'), 0)
      from public.transactions t
      where t.card_id = uc.id
        and t.payment_type = 'card'
        and t.spent_date >= pcy.cycle_start
        and t.spent_date <= pcy.cycle_end
    ), 0)::numeric(14,2) as prev_bill_amount,
    exists (
      select 1
      from public.credit_card_bill_payments bp
      where bp.card_id = uc.id
        and bp.cycle_end = pcy.cycle_end
    ) as prev_is_paid
  from public.user_cards uc
  cross join lateral public.cc_cycle_for_date(p_as_of_date, uc.statement_day, uc.due_day) cy
  cross join lateral public.cc_cycle_for_date((cy.cycle_start - 1)::date, uc.statement_day, uc.due_day) pcy
  where uc.card_type = 'credit'
),
cc_month_total as (
  select
    coalesce(sum(amount) filter (where type = 'debit'), 0)
    - coalesce(sum(amount) filter (where type = 'credit'), 0) as month_cc_spends
  from filtered
  where is_credit_card
),
cc_totals as (
  select
    coalesce(sum(current_amount), 0)::numeric(14,2) as total_current,
    count(*)::int as card_count,
    coalesce(jsonb_agg(jsonb_build_object(
      'card_id', card_id, 'card_name', card_name, 'bank_name', bank_name,
      'statement_day', statement_day, 'due_day', due_day,
      'cycle_start', cycle_start, 'cycle_end', cycle_end, 'due_date', due_date,
      'current_amount', current_amount,
      'prev_cycle_start', prev_cycle_start, 'prev_cycle_end', prev_cycle_end,
      'prev_due_date', prev_due_date, 'prev_bill_amount', prev_bill_amount,
      'prev_is_paid', prev_is_paid
    ) order by lower(card_name) asc), '[]'::jsonb) as cards
  from cc_current
),
totals as (
  select
    coalesce(sum(amount) filter (where type = 'credit'), 0)::numeric(14,2) as credit,
    coalesce(sum(amount) filter (where type = 'debit'), 0)::numeric(14,2) as debit,
    count(*)::int as tx_count
  from cash_filtered
),
tx_list as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'type', type, 'amount', amount, 'description', description,
    'spent_date', spent_date, 'created_at', created_at,
    'category_id', category_id, 'category_name', category_name, 'category_color', category_color,
    'payment_type', payment_type, 'card_id', card_id, 'card_name', card_name,
    'bank_name', bank_name, 'card_type', card_type, 'is_credit_card', is_credit_card
  ) order by spent_date desc, created_at desc), '[]'::jsonb) as items
  from filtered
),
cat_breakdown as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'category_name', category_name, 'category_color', category_color,
    'debit', debit_total, 'credit', credit_total, 'tx_count', cnt
  ) order by debit_total desc, credit_total desc, category_name asc), '[]'::jsonb) as items
  from (
    select category_name, category_color,
      coalesce(sum(amount) filter (where type = 'debit'), 0)::numeric(14,2) as debit_total,
      coalesce(sum(amount) filter (where type = 'credit'), 0)::numeric(14,2) as credit_total,
      count(*)::int as cnt
    from cash_filtered group by category_name, category_color
  ) s
),
daily_series as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', spent_date, 'credit', credit_total, 'debit', debit_total
  ) order by spent_date asc), '[]'::jsonb) as items
  from (
    select spent_date,
      coalesce(sum(amount) filter (where type = 'credit'), 0)::numeric(14,2) as credit_total,
      coalesce(sum(amount) filter (where type = 'debit'), 0)::numeric(14,2) as debit_total
    from cash_filtered group by spent_date
  ) d
),
all_categories as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'name', name, 'color', color
  ) order by sort_order asc, lower(name) asc), '[]'::jsonb) as items
  from public.categories
),
months as (
  select coalesce(jsonb_agg(month_key order by month_key asc), '[]'::jsonb) as items
  from (select distinct pg_catalog.to_char(spent_date, 'YYYY-MM') as month_key from public.transactions) m
)
select jsonb_build_object(
  'totals', jsonb_build_object(
    'credit', totals.credit,
    'debit', totals.debit,
    'net', (totals.credit - totals.debit)::numeric(14,2),
    'count', totals.tx_count,
    'cc_spends', coalesce(cc_month_total.month_cc_spends, 0)::numeric(14,2),
    'cc_unbilled_total', cc_totals.total_current,
    'cc_card_count', cc_totals.card_count
  ),
  'credit_cards', cc_totals.cards,
  'transactions', tx_list.items,
  'by_category', cat_breakdown.items,
  'daily_series', daily_series.items,
  'categories', all_categories.items,
  'available_months', months.items
)
from totals, cc_totals, cc_month_total, tx_list, cat_breakdown, daily_series, all_categories, months;
$$;

revoke all on function public.get_trakex_snapshot(date, date, date) from public, anon;
grant execute on function public.get_trakex_snapshot(date, date, date) to authenticated;

-- 6. Return all available statement cycles (current + historical) for one credit card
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
  cycle_rows as (
    select
      cy.cycle_start,
      cy.cycle_end,
      cy.due_date,
      (cy.cycle_end = v_curr_end) as is_current,
      (cy.cycle_end < p_as_of_date) as is_closed,
      coalesce((
        select
          coalesce(sum(t.amount) filter (where t.type = 'debit'), 0)
          - coalesce(sum(t.amount) filter (where t.type = 'credit'), 0)
        from public.transactions t
        where t.card_id = v_card.id
          and t.payment_type = 'card'
          and t.spent_date >= cy.cycle_start
          and t.spent_date <= cy.cycle_end
      ), 0)::numeric(14,2) as net_amount,
      coalesce((
        select count(*)::int
        from public.transactions t
        where t.card_id = v_card.id
          and t.payment_type = 'card'
          and t.spent_date >= cy.cycle_start
          and t.spent_date <= cy.cycle_end
      ), 0) as tx_count,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id, 'type', t.type, 'amount', t.amount,
          'description', t.description, 'spent_date', t.spent_date,
          'category_name', coalesce(c.name, 'Misc'),
          'category_color', coalesce(c.color, '#64748b')
        ) order by t.spent_date desc, t.created_at desc)
        from public.transactions t
        left join public.categories c on c.id = t.category_id
        where t.card_id = v_card.id
          and t.payment_type = 'card'
          and t.spent_date >= cy.cycle_start
          and t.spent_date <= cy.cycle_end
      ), '[]'::jsonb) as transactions,
      bp.id as payment_id,
      bp.paid_date,
      bp.bill_amount as paid_amount
    from months
    cross join lateral public.cc_cycle_for_date(
      public.clamped_month_date(months.m, v_card.statement_day),
      v_card.statement_day,
      v_card.due_day
    ) cy
    left join public.credit_card_bill_payments bp
      on bp.card_id = v_card.id and bp.cycle_end = cy.cycle_end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'cycle_start', cycle_start,
    'cycle_end', cycle_end,
    'due_date', due_date,
    'is_current', is_current,
    'is_closed', is_closed,
    'net_amount', net_amount,
    'tx_count', tx_count,
    'is_paid', (payment_id is not null),
    'paid_date', paid_date,
    'paid_amount', paid_amount,
    'transactions', transactions
  ) order by cycle_end desc), '[]'::jsonb)
  into v_cycles
  from cycle_rows;

  return jsonb_build_object(
    'card', jsonb_build_object(
      'id', v_card.id,
      'card_name', v_card.card_name,
      'bank_name', v_card.bank_name,
      'statement_day', v_card.statement_day,
      'due_day', v_card.due_day
    ),
    'cycles', v_cycles
  );
end;
$$;

revoke all on function public.get_cc_card_cycles(uuid, date) from public, anon;
grant execute on function public.get_cc_card_cycles(uuid, date) to authenticated;

-- 7. Atomically mark a closed statement cycle as Paid & log UPI bill closure Expense
create or replace function public.mark_cc_bill_paid(
  p_card_id uuid,
  p_cycle_start date,
  p_cycle_end date,
  p_paid_date date default current_date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_card public.user_cards%rowtype;
  v_bill numeric(14, 2);
  v_cat_id uuid;
  v_tx_id uuid;
  v_desc text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_card
    from public.user_cards
   where id = p_card_id
     and user_id = v_uid
     and card_type = 'credit';
  if not found then
    raise exception 'Credit card not found.';
  end if;

  if exists (
    select 1 from public.credit_card_bill_payments
     where user_id = v_uid and card_id = p_card_id and cycle_end = p_cycle_end
  ) then
    raise exception 'This statement cycle is already marked as paid.';
  end if;

  select
    coalesce(sum(t.amount) filter (where t.type = 'debit'), 0)
    - coalesce(sum(t.amount) filter (where t.type = 'credit'), 0)
  into v_bill
  from public.transactions t
  where t.user_id = v_uid
    and t.card_id = p_card_id
    and t.payment_type = 'card'
    and t.spent_date >= p_cycle_start
    and t.spent_date <= p_cycle_end;

  if v_bill is null or v_bill <= 0 then
    raise exception 'No payable balance in this statement cycle.';
  end if;

  select id into v_cat_id
    from public.categories
   where lower(name) = 'credit card bill'
   limit 1;

  v_desc := pg_catalog.left(
    format(
      'CC Bill — %s (%s)',
      v_card.card_name,
      pg_catalog.to_char(p_cycle_end, 'Mon YYYY')
    ),
    160
  );

  insert into public.transactions (
    user_id, category_id, type, amount, description, spent_date, payment_type, card_id
  )
  values (
    v_uid, v_cat_id, 'debit', v_bill, v_desc, coalesce(p_paid_date, current_date), 'upi', null
  )
  returning id into v_tx_id;

  insert into public.credit_card_bill_payments (
    user_id, card_id, cycle_start, cycle_end, bill_amount, paid_date, transaction_id
  )
  values (
    v_uid, p_card_id, p_cycle_start, p_cycle_end, v_bill, coalesce(p_paid_date, current_date), v_tx_id
  );

  return jsonb_build_object(
    'ok', true,
    'bill_amount', v_bill,
    'paid_date', coalesce(p_paid_date, current_date),
    'transaction_id', v_tx_id
  );
end;
$$;

revoke all on function public.mark_cc_bill_paid(uuid, date, date, date) from public, anon;
grant execute on function public.mark_cc_bill_paid(uuid, date, date, date) to authenticated;
