-- ============================================================================
-- Trakex Database — Part 7: Payment Type (Cash / UPI / Card) & Saved Card Link
-- Follows 06_cards_billing_and_friends.sql.
-- ============================================================================

alter table public.transactions
  add column if not exists payment_type text not null default 'cash',
  add column if not exists card_id uuid references public.user_cards(id) on delete set null;

alter table public.transactions
  drop constraint if exists transactions_payment_type_check;
alter table public.transactions
  add constraint transactions_payment_type_check
  check (payment_type in ('cash', 'upi', 'card'));

alter table public.transactions
  drop constraint if exists transactions_card_payment_check;
alter table public.transactions
  add constraint transactions_card_payment_check
  check (payment_type = 'card' or card_id is null);

create index if not exists idx_transactions_card_id
  on public.transactions (card_id)
  where card_id is not null;

-- Update single-round-trip snapshot RPC to return payment_type & card metadata
create or replace function public.get_trakex_snapshot(
  p_start_date date,
  p_end_date date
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
    coalesce(c.name, 'Misc') as category_name,
    coalesce(c.color, '#64748b') as category_color
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  left join public.user_cards uc on uc.id = t.card_id
  where t.spent_date >= p_start_date and t.spent_date <= p_end_date
),
totals as (
  select
    coalesce(sum(amount) filter (where type = 'credit'), 0)::numeric(14,2) as credit,
    coalesce(sum(amount) filter (where type = 'debit'), 0)::numeric(14,2) as debit,
    count(*)::int as tx_count
  from filtered
),
tx_list as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'type', type, 'amount', amount, 'description', description,
    'spent_date', spent_date, 'created_at', created_at,
    'category_id', category_id, 'category_name', category_name, 'category_color', category_color,
    'payment_type', payment_type, 'card_id', card_id, 'card_name', card_name, 'bank_name', bank_name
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
    from filtered group by category_name, category_color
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
    from filtered group by spent_date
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
  'totals', jsonb_build_object('credit', totals.credit, 'debit', totals.debit,
    'net', (totals.credit - totals.debit)::numeric(14,2), 'count', totals.tx_count),
  'transactions', tx_list.items,
  'by_category', cat_breakdown.items,
  'daily_series', daily_series.items,
  'categories', all_categories.items,
  'available_months', months.items
)
from totals, tx_list, cat_breakdown, daily_series, all_categories, months;
$$;

revoke all on function public.get_trakex_snapshot(date, date) from public, anon;
grant execute on function public.get_trakex_snapshot(date, date) to authenticated;
