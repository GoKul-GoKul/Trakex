-- ============================================================================
-- Trakex Database — Part 2: Global Deduplicated Categories, Transactions & RPC
-- ============================================================================

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 40),
  color text not null default '#0f5c63' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order smallint not null default 50,
  created_at timestamptz not null default pg_catalog.now()
);

create unique index if not exists idx_categories_name_lower
  on public.categories (lower(name));

alter table public.categories enable row level security;

revoke all on public.categories from public, anon, authenticated;
grant select, insert on public.categories to authenticated;
grant select, insert, update, delete on public.categories to service_role;

drop policy if exists "Authenticated users can view categories" on public.categories;
create policy "Authenticated users can view categories"
  on public.categories for select to authenticated using ( true );

drop policy if exists "Authenticated users can create categories" on public.categories;
create policy "Authenticated users can create categories"
  on public.categories for insert to authenticated with check ( true );

insert into public.categories (name, color, sort_order)
values
  ('Food', '#e59a24', 1),
  ('Fuel', '#be123c', 2),
  ('Public Transport', '#0f5c63', 3),
  ('Entertainment', '#6d28d9', 4),
  ('Salary', '#059669', 5),
  ('Misc', '#64748b', 6)
on conflict (lower(name)) do nothing;

create or replace function private.prepare_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_palette text[] := array[
    '#e59a24', '#be123c', '#0f5c63', '#6d28d9', '#059669', '#0284c7',
    '#ea580c', '#0891b2', '#9333ea', '#db2777', '#65a30d', '#475569'
  ];
  v_picked text;
  v_clean text;
begin
  v_clean := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(new.name, '')), '\s+', ' ', 'g');
  if pg_catalog.length(v_clean) < 1 or pg_catalog.length(v_clean) > 40 then
    raise exception 'Category name must be between 1 and 40 characters.';
  end if;
  if v_clean = lower(v_clean) then
    v_clean := pg_catalog.initcap(v_clean);
  end if;
  new.name := v_clean;

  if new.sort_order is null or new.sort_order >= 50 then
    select p.col into v_picked
      from unnest(v_palette) with ordinality as p(col, ord)
      left join public.categories c on lower(c.color) = lower(p.col)
     group by p.col, p.ord
     order by count(c.id) asc, p.ord asc
     limit 1;
    new.color := coalesce(v_picked, '#0f5c63');
    new.sort_order := 50;
  end if;
  return new;
end;
$$;

revoke execute on function private.prepare_category() from public, anon, authenticated;

drop trigger if exists trg_categories_prepare on public.categories;
create trigger trg_categories_prepare
  before insert on public.categories
  for each row execute function private.prepare_category();

create or replace function public.get_or_create_category(p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_clean text;
  v_row public.categories%rowtype;
begin
  v_clean := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  if pg_catalog.length(v_clean) < 1 or pg_catalog.length(v_clean) > 40 then
    raise exception 'Category name must be between 1 and 40 characters.';
  end if;

  select * into v_row from public.categories where lower(name) = lower(v_clean) limit 1;
  if not found then
    insert into public.categories (name, sort_order)
    values (v_clean, 50)
    on conflict (lower(name)) do nothing
    returning * into v_row;
    if not found then
      select * into v_row from public.categories where lower(name) = lower(v_clean) limit 1;
    end if;
  end if;

  return jsonb_build_object('id', v_row.id, 'name', v_row.name, 'color', v_row.color);
end;
$$;

revoke all on function public.get_or_create_category(text) from public, anon;
grant execute on function public.get_or_create_category(text) to authenticated;

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  type text not null check (type in ('credit', 'debit')),
  amount numeric(12, 2) not null check (amount > 0),
  description text not null check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 160),
  spent_date date not null default current_date,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_transactions_user_spent_date
  on public.transactions (user_id, spent_date desc, created_at desc);

create index if not exists idx_transactions_category_id
  on public.transactions (category_id)
  where category_id is not null;

alter table public.transactions enable row level security;

revoke all on public.transactions from public, anon;
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.transactions to service_role;

drop policy if exists "Users can view own transactions" on public.transactions;
create policy "Users can view own transactions"
  on public.transactions for select to authenticated using ( (select auth.uid()) = user_id );

drop policy if exists "Users can insert own transactions" on public.transactions;
create policy "Users can insert own transactions"
  on public.transactions for insert to authenticated with check ( (select auth.uid()) = user_id );

drop policy if exists "Users can update own transactions" on public.transactions;
create policy "Users can update own transactions"
  on public.transactions for update to authenticated
  using ( (select auth.uid()) = user_id )
  with check ( (select auth.uid()) = user_id );

drop policy if exists "Users can delete own transactions" on public.transactions;
create policy "Users can delete own transactions"
  on public.transactions for delete to authenticated using ( (select auth.uid()) = user_id );

drop trigger if exists trg_transactions_updated_at on public.transactions;
create trigger trg_transactions_updated_at
  before update on public.transactions
  for each row execute function private.set_updated_at();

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
    coalesce(c.name, 'Misc') as category_name,
    coalesce(c.color, '#64748b') as category_color
  from public.transactions t
  left join public.categories c on c.id = t.category_id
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
    'category_id', category_id, 'category_name', category_name, 'category_color', category_color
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
