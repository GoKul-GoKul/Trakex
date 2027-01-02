-- ============================================================================
-- Trakex Database — Part 14: Income vs Expense Categories (Read-Only for Users)
-- • Adds transaction_type ('income' | 'expense') to public.categories
-- • Seeds curated Income & Expense categories with Misc strictly last
-- • Disables user-created categories (read-only SELECT for authenticated users)
-- Safe and idempotent to run in Supabase SQL Editor.
-- ============================================================================

-- 1. Add transaction_type column (safe on existing databases)
alter table public.categories
  add column if not exists transaction_type text not null default 'expense';

alter table public.categories
  drop constraint if exists categories_transaction_type_check;
alter table public.categories
  add constraint categories_transaction_type_check
  check (transaction_type in ('income', 'expense'));

-- 2. Classify any existing income-like rows accurately
update public.categories
   set transaction_type = 'income'
 where lower(name) in (
   'salary', 'bonus', 'income', 'freelance', 'business',
   'investments', 'investment', 'dividends', 'dividend',
   'interest', 'refunds', 'refund', 'cashback',
   'rental income', 'gifts received', 'allowance', 'tripex settlement'
 );

-- 3. Replace single-name unique index with (lower(name), transaction_type)
--    so BOTH 'income' and 'expense' can have their own 'Misc' row
drop index if exists public.idx_categories_name_lower;
create unique index if not exists idx_categories_name_type_lower
  on public.categories (lower(name), transaction_type);

-- 4. Keep existing 'Misc' as expense Misc at sort_order = 999
update public.categories
   set sort_order = 999
 where lower(name) in ('misc', 'miscellaneous');

-- 5. Seed curated EXPENSE categories (Misc strictly last at 999)
insert into public.categories (name, color, sort_order, transaction_type)
values
  ('Food', '#E59A24', 10, 'expense'),
  ('Groceries', '#65A30D', 20, 'expense'),
  ('Fuel', '#BE123C', 30, 'expense'),
  ('Public Transport', '#0F5C63', 40, 'expense'),
  ('Cab & Auto', '#0891B2', 50, 'expense'),
  ('Shopping', '#0284C7', 60, 'expense'),
  ('Bills & Utilities', '#475569', 70, 'expense'),
  ('Rent', '#7C3AED', 80, 'expense'),
  ('Travel & Stay', '#6D28D9', 90, 'expense'),
  ('Hotel', '#9333EA', 100, 'expense'),
  ('Entertainment', '#DB2777', 110, 'expense'),
  ('Subscriptions', '#EC4899', 120, 'expense'),
  ('Health & Medical', '#DC2626', 130, 'expense'),
  ('Fitness & Sports', '#EA580C', 140, 'expense'),
  ('Education', '#2563EB', 150, 'expense'),
  ('Personal Care', '#C026D3', 160, 'expense'),
  ('Electronics', '#1D4ED8', 170, 'expense'),
  ('Home & Maintenance', '#B45309', 180, 'expense'),
  ('Insurance', '#334155', 190, 'expense'),
  ('EMI & Loans', '#991B1B', 200, 'expense'),
  ('Gifts & Donations', '#E11D48', 210, 'expense'),
  ('Pets', '#D97706', 220, 'expense'),
  ('Taxes', '#52525B', 230, 'expense'),
  ('Credit Card Bill', '#B45309', 240, 'expense'),
  ('Tea, Coffee & Snacks', '#CA8A04', 250, 'expense'),
  ('Fastag & Tolls', '#0369A1', 260, 'expense'),
  ('Parking', '#475569', 270, 'expense'),
  ('Vehicle Service & Repairs', '#7F1D1D', 280, 'expense'),
  ('Flights & Trains', '#1E40AF', 290, 'expense'),
  ('Activities & Sightseeing', '#7E22CE', 300, 'expense'),
  ('Mobile & Internet', '#0284C7', 310, 'expense'),
  ('Electricity & Water', '#0F766E', 320, 'expense'),
  ('Clothing & Accessories', '#BE185D', 330, 'expense'),
  ('Pharmacy & Medicine', '#E11D48', 340, 'expense'),
  ('Laundry & Dry Cleaning', '#0891B2', 350, 'expense'),
  ('Domestic Help & Maid', '#65A30D', 360, 'expense'),
  ('Family & Kids', '#D946EF', 370, 'expense'),
  ('Alcohol & Nightlife', '#6B21A8', 380, 'expense'),
  ('Stationery & Office', '#334155', 390, 'expense'),
  ('Bank Charges & Fees', '#71717A', 400, 'expense'),
  ('Investments & SIP', '#15803D', 410, 'expense'),
  ('Lending / Given', '#B91C1C', 420, 'expense'),
  ('Misc', '#64748B', 999, 'expense')
on conflict (lower(name), transaction_type) do update
  set sort_order = excluded.sort_order
  where lower(public.categories.name) = 'misc';

-- 6. Seed curated INCOME categories (Misc strictly last at 999)
insert into public.categories (name, color, sort_order, transaction_type)
values
  ('Salary', '#059669', 10, 'income'),
  ('Bonus', '#10B981', 20, 'income'),
  ('Freelance', '#0D9488', 30, 'income'),
  ('Business', '#0284C7', 40, 'income'),
  ('Investments', '#16A34A', 50, 'income'),
  ('Dividends', '#15803D', 60, 'income'),
  ('Interest', '#0F766E', 70, 'income'),
  ('Rental Income', '#0891B2', 80, 'income'),
  ('Refunds', '#2563EB', 90, 'income'),
  ('Cashback', '#7C3AED', 100, 'income'),
  ('Gifts Received', '#DB2777', 110, 'income'),
  ('Allowance', '#65A30D', 120, 'income'),
  ('Tripex Settlement', '#4F46E5', 130, 'income'),
  ('Commission & Tips', '#059669', 140, 'income'),
  ('Reimbursement', '#0284C7', 150, 'income'),
  ('Asset Sale / Resell', '#0D9488', 160, 'income'),
  ('Pension / Stipend', '#16A34A', 170, 'income'),
  ('Money Repaid', '#0F766E', 180, 'income'),
  ('Lottery & Rewards', '#7C3AED', 190, 'income'),
  ('Misc', '#64748B', 999, 'income')
on conflict (lower(name), transaction_type) do update
  set sort_order = excluded.sort_order
  where lower(public.categories.name) = 'misc';

-- 7. Disallow users from creating custom categories (read-only for authenticated)
drop policy if exists "Authenticated users can create categories" on public.categories;
revoke insert, update, delete on public.categories from public, anon, authenticated;
grant select on public.categories to authenticated;
grant select, insert, update, delete on public.categories to service_role;

-- Keep get_or_create_category for service_role/internal RPCs only
revoke execute on function public.get_or_create_category(text) from public, anon, authenticated;
grant execute on function public.get_or_create_category(text) to service_role;

-- 8. Also check transaction_type is included cleanly in get_trakex_snapshot
--    (No breaking changes — adds 'transaction_type' and 'sort_order' to each category item)
create or replace function public.list_categories_by_type(
  p_transaction_type text default null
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
        'id', c.id,
        'name', c.name,
        'color', c.color,
        'sort_order', c.sort_order,
        'transaction_type', c.transaction_type
      )
      order by
        case when lower(c.name) in ('misc', 'miscellaneous') then 1 else 0 end asc,
        c.sort_order asc,
        lower(c.name) asc
    ),
    '[]'::jsonb
  )
  from public.categories c
  where p_transaction_type is null
     or c.transaction_type = lower(p_transaction_type);
$$;

revoke all on function public.list_categories_by_type(text) from public, anon;
grant execute on function public.list_categories_by_type(text) to authenticated;

analyze public.categories;
