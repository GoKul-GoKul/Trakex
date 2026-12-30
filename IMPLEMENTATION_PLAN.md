# Trakex — Step-by-Step Implementation Plan

> **Purpose:** An actionable, engineering-grade playbook for executing [`SCALING_PLAN.md`](./SCALING_PLAN.md) using **open-source and \$0 free-tier infrastructure**.
>
> Every step explicitly documents:
> - **Why it is used** (architectural rationale)
> - **What problem it solves** (concrete issue in current Trakex or at scale)
> - **How it will be useful** (long-term benefits for users & developers)
> - **How it is implemented** (exact commands, SQL, files, and patterns)
> - **Done check** (how to verify the step succeeded)

---

## Execution Overview

| Phase | Deliverable | Est. Effort | Cost |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Harden existing Trakex DB, Edge Function, security & automated backups | 1–2 weeks | **\$0** |
| **Phase 1** | `pnpm` + Turborepo monorepo, local Docker OSS stack & shared packages | 1 week | **\$0** |
| **Phase 2** | Modern Web App PWA + Isolated Admin Portal on Cloudflare Pages | 2–3 weeks | **\$0** |
| **Phase 3** | Modular Monolith API (`Fastify` + `Drizzle` + `Upstash` + `PostHog` + `Grafana`) | 2–3 weeks | **\$0** |
| **Phase 4** | Mobile App (`React Native + Expo` offline-first SQLite + Push + Biometrics) | 3–4 weeks | **\$0** |
| **Phase 5** | Tripex (Group Splits), Async Queues (`pg-boss`) & Receipt/Export Storage (R2) | 2–3 weeks | **\$0** |
| **Phase 6** | Extract Microservices onto Self-Hosted OSS (`Coolify` / Oracle Free or VPS) | When triggered | **\$0 – \$12/mo** |
| **Phase 7** | CI/CD Hardening, Load Testing (`k6`), Monitoring & Disaster Recovery Drills | Ongoing | **\$0** |

---

## Phase 0 — Harden Current Trakex (Fix Bottlenecks & Security First)

> Complete Phase 0 **before** rewriting UI or adding mobile/microservices. All changes run directly in your existing repo and Supabase Free project.

### Step 0.1 — Paginate Transactions & Split the Snapshot RPC

- **Why it is used:** Separates lightweight summary/aggregation queries from potentially huge transaction lists using keyset (cursor) pagination.
- **What problem it solves:** `public.get_trakex_snapshot` in `supabase/02_categories_and_transactions.sql` uses `jsonb_agg` to return *every* transaction in one JSON blob and scans all user rows to compute `available_months`. With the `"all"` preset (`2020-01-01` → today), active users hit slow queries, high Supabase egress (5 GB/mo cap), and laggy phones.
- **How it will be useful:** Keeps API payloads tiny (<20 KB/page), cuts DB memory/CPU dramatically, enables infinite scroll on Web & Mobile, and keeps you inside the free 500 MB / 5 GB egress limits for years.
- **How it is implemented:**
  1. Create a new migration file `supabase/03_scaling_and_security.sql`.
  2. Add a composite cursor index and soft-delete / currency / timezone-ready columns:
     ```sql
     alter table public.transactions
       add column if not exists currency char(3) not null default 'INR',
       add column if not exists amount_minor bigint,
       add column if not exists idempotency_key text,
       add column if not exists deleted_at timestamptz;

     -- Backfill minor units (paise) safely from numeric(12,2)
     update public.transactions
        set amount_minor = round(amount * 100)::bigint
      where amount_minor is null;

     create unique index if not exists idx_transactions_user_idempotency
       on public.transactions (user_id, idempotency_key)
       where idempotency_key is not null;

     create index if not exists idx_transactions_cursor
       on public.transactions (user_id, spent_date desc, created_at desc, id desc)
       where deleted_at is null;
     ```
  3. Add a paginated RPC `public.list_transactions_page(p_start_date, p_end_date, p_limit, p_cursor_date, p_cursor_created, p_cursor_id)`:
     ```sql
     create or replace function public.list_transactions_page(
       p_start_date date,
       p_end_date date,
       p_limit int default 50,
       p_cursor_date date default null,
       p_cursor_created timestamptz default null,
       p_cursor_id uuid default null
     )
     returns table (
       id uuid, type text, amount numeric, amount_minor bigint, currency char(3),
       description text, spent_date date, created_at timestamptz,
       category_id uuid, category_name text, category_color text
     )
     language sql stable security invoker set search_path = ''
     as $$
       select t.id, t.type, t.amount, t.amount_minor, t.currency,
              t.description, t.spent_date, t.created_at,
              t.category_id,
              coalesce(c.name, 'Misc'),
              coalesce(c.color, '#64748b')
         from public.transactions t
         left join public.categories c on c.id = t.category_id
        where t.deleted_at is null
          and t.spent_date between p_start_date and p_end_date
          and (
            p_cursor_date is null
            or (t.spent_date, t.created_at, t.id) < (p_cursor_date, p_cursor_created, p_cursor_id)
          )
        order by t.spent_date desc, t.created_at desc, t.id desc
        limit least(greatest(p_limit, 1), 100);
     $$;
     revoke all on function public.list_transactions_page(date, date, int, date, timestamptz, uuid) from public, anon;
     grant execute on function public.list_transactions_page(date, date, int, date, timestamptz, uuid) to authenticated;
     ```
  4. Keep `get_trakex_summary(p_start_date, p_end_date)` for totals, `by_category`, and `daily_series` only (never returning raw transaction arrays).
  5. Add a `"Load more"` button / IntersectionObserver in `js/trakex-ui.js` passing the last row's `(spent_date, created_at, id)`.
- **Done check:** Query returns max 50 rows per call; adding a 200-row seed script still loads the page in <100 ms with working pagination.

---

### Step 0.2 — Separate System Categories from User Custom Categories

- **Why it is used:** Enforces data ownership and multi-tenant isolation for categories.
- **What problem it solves:** Currently `public.categories` allows *any* authenticated user to `INSERT` (`with check (true)`) into a single shared table visible to everyone—creating spam, profanity, and name-collision risk.
- **How it will be useful:** Gives every user clean curated defaults *plus* private custom categories they can freely rename, recolor, or delete without impacting anyone else.
- **How it is implemented:**
  1. In `supabase/03_scaling_and_security.sql`, add `user_id uuid references auth.users(id) on delete cascade` (nullable: `NULL` = read-only global system category) and `is_system boolean not null default false`.
  2. Replace the unique index `(lower(name))` with:
     - System unique: `create unique index idx_categories_system_name on public.categories (lower(name)) where user_id is null;`
     - Per-user unique: `create unique index idx_categories_user_name on public.categories (user_id, lower(name)) where user_id is not null;`
  3. Update RLS policies:
     - `SELECT`: `using (user_id is null or user_id = (select auth.uid()))`
     - `INSERT`: `with check (user_id = (select auth.uid()) and is_system = false)`
     - `UPDATE` / `DELETE`: `using (user_id = (select auth.uid()) and is_system = false)`
  4. Update `get_or_create_category(p_name)` to check system categories first, then the caller's own `user_id` categories.
- **Done check:** User A creating `"Chai"` is invisible to User B; neither user can modify system categories (`Food`, `Fuel`, `Salary`, etc.).

---

### Step 0.3 — Eliminate Public Username Enumeration & Secure Auth

- **Why it is used:** Protects user privacy and prevents brute-force/account-harvesting attacks.
- **What problem it solves:** `public.resolve_login_email(p_username)` in `supabase/01_auth_and_users.sql` is executable by `anon` and returns the user's raw email address directly.
- **How it will be useful:** Stops attackers from scraping your user email list while keeping Trakex's friendly Username + Password login UX.
- **How it is implemented:**
  1. Create a Supabase Edge Function `supabase/functions/auth-login/index.ts` that accepts `{ identifier, password }`:
     - Uses `service_role` **only on the server** to resolve `username → email` internally (never returning the email on failure).
     - Calls `signInWithPassword({ email, password })` server-side.
     - Always returns generic `"Invalid username or password."` (`401`) on either unknown user or wrong password.
     - Optional: verify a free **Cloudflare Turnstile** CAPTCHA token after failed attempts.
  2. Revoke `anon` access to `resolve_login_email`:
     ```sql
     revoke execute on function public.resolve_login_email(text) from public, anon, authenticated;
     ```
  3. Add user `timezone` (`text not null default 'Asia/Kolkata'`) to `public.user_accounts`. *(No `city` or `currency` fields on user accounts for now; user payment profile uses encrypted `user_upi_details` + `user_cards` added in `supabase/04_my_accounts_upi_and_cards.sql`.)*
  4. Update `js/auth.js` to call `/functions/v1/auth-login` instead of `resolve_login_email`, and compute today's default date using the user's local timezone consistently.
- **Done check:** Calling `supabase.rpc('resolve_login_email', ...)` with the anon key returns `permission denied`; valid username login still works via Edge Function.

---

### Step 0.4 — Paginate Admin Edge Function, Lock CORS & Add Audit Logs

- **Why it is used:** Enables safe administration beyond 1,000 users and records accountability for privileged actions.
- **What problem it solves:** `supabase/functions/admin-users/index.ts` hard-caps at `perPage: 1000`, sorts in memory, allows `Access-Control-Allow-Origin: "*"`, and leaves zero record of who deleted a user or reset a password.
- **How it will be useful:** Admin dashboard stays fast with 100,000+ users, blocks unauthorized browser origins, and gives a tamper-evident history for debugging and compliance.
- **How it is implemented:**
  1. Create `public.admin_audit_logs` table (service_role insert/select only; no public access):
     ```sql
     create table if not exists public.admin_audit_logs (
       id uuid primary key default gen_random_uuid(),
       actor_id uuid not null,
       action text not null,
       target_user_id uuid,
       metadata jsonb not null default '{}'::jsonb,
       created_at timestamptz not null default pg_catalog.now()
     );
     alter table public.admin_audit_logs enable row level security;
     revoke all on public.admin_audit_logs from public, anon, authenticated;
     ```
  2. In `supabase/functions/admin-users/index.ts`:
     - Replace `"*"` with an allowlist read from `Deno.env.get("ALLOWED_ORIGINS")` (comma-separated).
     - Query `public.user_accounts` with `ilike` search + `.range(from, to)` + `{ count: "exact" }` driven by `?page=1&limit=25&q=...` query params.
     - Insert a row into `admin_audit_logs` on every `POST`, `PATCH`, and `DELETE`.
- **Done check:** Requests from an unknown `Origin` are blocked by CORS; `GET /admin-users?page=1&limit=10&q=rahul` returns paginated results + `totalCount`; resetting a password inserts an audit row.

---

### Step 0.5 — Nightly Free Automated Backups & Keep-Alive (Zero Data Loss)

- **Why it is used:** Protects against accidental deletes, bad migrations, and Supabase Free's 7-day inactivity auto-pause.
- **What problem it solves:** Supabase Free has **no automated backups or PITR** and **pauses idle databases after 7 days**.
- **How it will be useful:** Ensures you can always restore Trakex in minutes at **\$0/month** and your app never wakes up to a paused database.
- **How it is implemented:**
  1. Sign up for free **Cloudflare R2** (10 GB free, \$0 egress). Create a private bucket `trakex-backups` and an API token scoped to that bucket.
  2. Add GitHub Actions secrets: `DATABASE_URL`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `BACKUP_GPG_PASSPHRASE`, `HEALTH_URL`.
  3. Create `.github/workflows/db-backup-and-keepalive.yml`:
     ```yaml
     name: DB Backup & Keep-Alive
     on:
       schedule:
         - cron: "0 2 * * *"   # Daily at 02:00 UTC (prevents 7-day pause too!)
       workflow_dispatch:
     jobs:
       backup:
         runs-on: ubuntu-latest
         steps:
           - name: Install postgres client & aws cli
             run: sudo apt-get update && sudo apt-get install -y postgresql-client awscli
           - name: Dump, compress & encrypt database
             env:
               DATABASE_URL: ${{ secrets.DATABASE_URL }}
               PASSPHRASE: ${{ secrets.BACKUP_GPG_PASSPHRASE }}
             run: |
               FILE="trakex-$(date -u +%Y%m%d).sql.gz.gpg"
               pg_dump "$DATABASE_URL" --no-owner --no-privileges \
                 | gzip -9 \
                 | gpg --batch --yes --passphrase "$PASSPHRASE" --symmetric --cipher-algo AES256 -o "$FILE"
               echo "FILE=$FILE" >> "$GITHUB_ENV"
           - name: Upload to Cloudflare R2
             env:
               AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}
               AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}
               AWS_DEFAULT_REGION: auto
             run: |
               aws s3 cp "$FILE" "s3://trakex-backups/$FILE" --endpoint-url "${{ secrets.R2_ENDPOINT }}"
     ```
  4. Configure an R2 **Lifecycle Rule** to auto-delete backups older than 30 days (keeps storage well under 10 GB forever).
- **Done check:** Trigger workflow manually in GitHub Actions; download the `.sql.gz.gpg` file from R2, decrypt locally, and test-restore into a local Postgres database.

---

## Phase 1 — Monorepo & Local Open-Source Dev Stack

### Step 1.1 — Initialize `pnpm` + `Turborepo` Monorepo

- **Why it is used:** Manages Web, Mobile, Admin, Backend, and shared code cleanly in one repository with cached incremental builds.
- **What problem it solves:** Without a monorepo, you end up duplicating money formatting, theme hex codes, Zod validators, and API types across 3–4 separate repos—causing drift and bugs.
- **How it will be useful:** Change a theme color or transaction field once and TypeScript flags every affected app (Web, Mobile, Admin, API) immediately.
- **How it is implemented:**
  1. Create root `pnpm-workspace.yaml`:
     ```yaml
     packages:
       - "apps/*"
       - "packages/*"
       - "services/*"
     ```
  2. Install Turborepo & TypeScript as root dev dependencies:
     ```bash
     pnpm init
     pnpm add -D turbo typescript eslint prettier vitest
     ```
  3. Create `turbo.json` with `build`, `dev`, `lint`, `test`, and `typecheck` pipelines.
  4. Keep the legacy vanilla site in `legacy/` temporarily while migrating so production stays live uninterrupted.
- **Done check:** `pnpm turbo run build lint test` runs cleanly across workspace packages with remote/local caching.

---

### Step 1.2 — Add Local Open-Source Docker Compose Stack

- **Why it is used:** Mirrors your production infrastructure locally using 100% open-source containers.
- **What problem it solves:** Developing directly against your live Supabase/production database risks corrupting real user data and requires internet access to code.
- **How it will be useful:** Every developer runs PostgreSQL, Redis-compatible cache, S3 storage, and email testing locally in one command at **\$0 cost**.
- **How it is implemented:** Create `infra/docker-compose.yml`:
  - `postgres:16-alpine` (primary DB, port `5432`)
  - `valkey/valkey:8-alpine` (BSD open-source Redis fork, port `6379`)
  - `minio/minio` (S3-compatible stand-in for Cloudflare R2, ports `9000`/`9001`)
  - `axllent/mailpit` (catches password-reset & invite emails locally, UI port `8025`)
  - *(Optional later)* `rabbitmq:3-management-alpine` for queue testing
- **Done check:** `docker compose -f infra/docker-compose.yml up -d` starts all services healthy; `localhost:8025` opens Mailpit and `localhost:9001` opens MinIO.

---

### Step 1.3 — Extract Shared Packages (`design-tokens`, `domain-utils`, `schemas`)

- **Why it is used:** Centralizes pure business logic, UI themes, and data contracts.
- **What problem it solves:** Eliminates floating-point money bugs, inconsistent date parsing across timezones, and duplicated theme definitions across CSS and React Native.
- **How it will be useful:** Enables unit testing core Trakex logic once (100% reusable by Web, Mobile, Admin, and API).
- **How it is implemented:**
  1. `packages/design-tokens`: Move the exact color palettes from `styles/theme.css` (`teal-amber`, `royal-violet`, `crimson-gold`) into `tokens.json` and export:
     - `themes.css` generator (for Web/Admin)
     - `themes.ts` typed object (for React Native / Expo)
  2. `packages/domain-utils`: Port and unit-test helpers from `js/trakex.js`:
     - `formatMoney(amountMinor, currency, locale)` (supports `INR`, `USD`, `EUR`, etc.)
     - `toMinorUnits(decimalStr)` & `fromMinorUnits(minor)` (no float rounding bugs!)
     - `getMonthBounds(monthKey)`, `daysBetweenInclusive()`, timezone-safe `todayInTz(ianaTz)`
     - `simplifyDebts(balances)` (greedy min-transfer algorithm ready for Tripex)
  3. `packages/schemas`: Define **Zod** schemas (`TransactionCreateSchema`, `CategorySchema`, `PaginationSchema`, `TripexExpenseSchema`).
- **Done check:** `pnpm --filter @trakex/domain-utils test` passes unit tests covering paise math, leap-year month bounds, IST/UTC date boundaries, and debt simplification.

---

## Phase 2 — Modern Web App & Isolated Admin Portal (\$0 Cloudflare Pages)

### Step 2.1 — Rebuild Web App (`apps/web`) as React + Vite + TS PWA

- **Why it is used:** Upgrades the vanilla ES-module UI to a type-safe, componentized, offline-capable PWA with proper bundling (eliminating dynamic CDN imports).
- **What problem it solves:** Fixes the CDN outage risk (`esm.sh`/`jsdelivr` in `js/auth.js`), removes manual DOM string templates (`innerHTML`), makes complex views (infinite scroll, Tripex, budgets) maintainable, and provides reliable offline expense entry.
- **How it will be useful:** Faster loads, optimistic updates (UI updates immediately on add/edit), automatic caching, accessible charts, and smooth multi-language support (English + Tamil using `Noto Sans Tamil`).
- **How it is implemented:**
  1. Scaffold inside `apps/web`:
     ```bash
     pnpm create vite apps/web --template react-ts
     pnpm --filter web add @tanstack/react-query zustand tailwindcss @tailwindcss/vite recharts lucide-react dexie i18next react-i18next
     pnpm --filter web add -D vite-plugin-pwa
     ```
  2. Wire `packages/design-tokens` CSS variables so the 3-theme switcher works identically.
  3. Configure `vite-plugin-pwa` (Workbox) for precaching shell/fonts and offline fallback.
  4. Use **Dexie.js** (IndexedDB) to store a local `outbox` table for offline writes; flush automatically on the browser `online` event with each entry's `idempotencyKey`.
  5. Deploy to **Cloudflare Pages** (connect GitHub repo, root `apps/web`, build command `pnpm --filter web build`, output `dist`) — **unlimited free bandwidth**.
  6. Remove hardcoded Supabase URLs/keys; inject strictly via build-time `VITE_API_URL` env vars.
- **Done check:** Lighthouse PWA + Performance score ≥ 90; turning DevTools Network Offline still lets you view cached transactions and queue a new expense that syncs when reconnected.

---

### Step 2.2 — Split Out Isolated Admin Portal (`apps/admin`)

- **Why it is used:** Separates high-privilege admin UI/bundle from consumer traffic.
- **What problem it solves:** Currently admin screens live inside `index.html` and `js/app.js`, exposing admin UI structure, routes, and JS code to every normal user.
- **How it will be useful:** Lets you deploy strict Cloudflare Access/WAF/CSP rules and mandatory MFA exclusively on `admin.trakex.example.com`.
- **How it is implemented:**
  1. Scaffold `apps/admin` with `React + Vite + TS + TanStack Table + TanStack Query`.
  2. Implement server-side paginated user table, search, role management, password reset trigger, and **Audit Logs** tab.
  3. Deploy as a **separate Cloudflare Pages project** (`admin.*` subdomain). Optionally protect the entire domain with **Cloudflare Zero Trust Access (Free up to 50 users)** as an extra login wall before the app even loads!
- **Done check:** Consumer bundle (`apps/web/dist`) contains zero admin code; `admin.*` requires both Cloudflare/admin auth and `role === 'admin'`.

---

## Phase 3 — Modular Monolith API Backend (\$0 Free Tier)

### Step 3.1 — Build `apps/api` with Fastify + Drizzle + OpenAPI

- **Why it is used:** Places a clean, typed, rate-limited API layer between *all* clients (Web, Mobile, Admin) and PostgreSQL—organized into domain modules ready to become microservices later.
- **What problem it solves:** Decouples clients from Supabase-specific RPCs, prevents vendor lock-in, enforces business logic/validation uniformly for both Web & Mobile, and supports idempotency, caching, and OpenTelemetry.
- **How it will be useful:** You can swap database hosts, Auth providers, or split any module into its own Docker service **without updating the Web or Mobile app**.
- **How it is implemented:**
  1. Scaffold `apps/api` using **Fastify** (lighter RAM/CPU than NestJS—great for free tiers!) + **Drizzle ORM** + **`@fastify/swagger`** (OpenAPI 3.1) + **`zod`** (`fastify-type-provider-zod`).
  2. Structure folders to mirror future microservices:
     ```text
     apps/api/src/modules/
       ├── auth/         (JWT verify, profile, TZ, encrypted UPI ID, cards, login proxy)
       ├── ledger/       (accounts, transactions, cursor pagination, idempotency)
       ├── categories/   (system + user custom categories)
       ├── analytics/    (rollups, chart endpoints, CSV export)
       ├── tripex/       (phase 5: groups, splits, settlements)
       └── admin/        (paginated users, audit logs)
     ```
  3. Enforce strict **no-cross-module-table-imports** via ESLint boundary rules (`eslint-plugin-boundaries`) so modules stay cleanly extractable.
  4. Generate `packages/api-client` directly from `/openapi.json`:
     ```bash
     pnpm dlx openapi-typescript http://localhost:3000/openapi.json -o packages/api-client/src/schema.d.ts
     ```
  5. **\$0 Deployment options:**
     - **Option A (Best Always-Free):** Docker container on **Oracle Cloud Always Free ARM** (2 OCPU / 12 GB RAM) managed by **Coolify**.
     - **Option B (Easiest Zero-Ops):** **Google Cloud Run** (2M free req/mo, scales to zero; set \$5 billing alert) or **Render Free** (accept 50 s cold start on idle).
- **Done check:** `/openapi.json` serves valid spec; `GET /v1/transactions` returns paginated results; duplicate `POST /v1/transactions` with the same `Idempotency-Key` returns the original record without creating a duplicate.

---

### Step 3.2 — Add Upstash Redis Caching & Rate Limiting (\$0)

- **Why it is used:** Protects Postgres from repetitive read queries and blocks brute-force/spam traffic.
- **What problem it solves:** Repeated dashboard loads, category fetches, and auth attempts waste DB CPU and free-tier egress.
- **How it will be useful:** Cuts dashboard latency to <30 ms and prevents malicious bots from exhausting free quotas.
- **How it is implemented:**
  1. Create a free **Upstash Redis** DB (250 MB, 500K commands/mo — \$0, no card needed) or use local **Valkey** in dev.
  2. Cache behind a thin `CachePort` interface (so switching Upstash ↔ Valkey is 1 env var):
     - `categories:{userId}` — TTL 1 hour (invalidate on create/update/delete).
     - `summary:{userId}:{start}:{end}` — TTL 10 min (invalidate on transaction write).
  3. Add sliding-window rate limits:
     - `/v1/auth/*`: 10 req / min per IP.
     - General API: 120 req / min per `userId`.
- **Done check:** Second call to `/v1/categories` hits cache (`X-Cache: HIT`); sending 15 rapid login requests returns `429 Too Many Requests`.

---

### Step 3.3 — Wire Free Observability, Error Tracking, Feature Flags & Email

- **Why it is used:** Gives production visibility into bugs, slow queries, and feature rollouts before users complain.
- **What problem it solves:** Without structured logs, traces, error tracking, and flags, diagnosing issues across Web + Mobile + API is guesswork.
- **How it will be useful:** Catches crashes with stack traces, tracks feature adoption (e.g., Tripex usage), lets you turn features on/off remotely without redeploying, and sends reliable password-reset/invite emails—all for **\$0**.
- **How it is implemented:**
  1. **Structured logging (`pino`):** JSON logs with `requestId`, `userId` (hashed/opaque ID only—no emails/PII), `route`, `durationMs`.
  2. **Error Tracking & Analytics & Flags (`PostHog Free`):** 1M events/mo, 1M flag checks/mo, **100K error exceptions/mo**, 5K replays/mo, hard-capped free tier (no surprise bills). Wrap Tripex behind a `tripex_enabled` flag.
  3. **Metrics & Traces (`OpenTelemetry` → `Grafana Cloud Free`):** Export API latency, error rate, and DB query durations via OTLP (10K metric series, 50 GB logs, 50 GB traces/mo free).
  4. **Email (`Resend Free`):** 3,000 emails/mo (100/day hard cap) with verified custom domain SPF/DKIM records. Use **Mailpit** locally so dev tests never waste quota.
- **Done check:** Throwing a test error in Web/API appears in PostHog/Grafana within 30 s with trace ID; toggling `tripex_enabled` hides/shows the Tripex tab live.

---

## Phase 4 — Mobile App (`React Native + Expo`, Offline-First)

### Step 4.1 — Scaffold Expo App & Share Packages

- **Why it is used:** Ships native iOS & Android apps using the same TypeScript codebase, themes, validation, and API client as Web.
- **What problem it solves:** Maintaining separate Swift + Kotlin + JS codebases triples engineering effort and diverges business logic.
- **How it will be useful:** Log an expense in 2 seconds on the go, with native feel and consistent Trakex branding (`teal-amber`, `royal-violet`, `crimson-gold`).
- **How it is implemented:**
  1. Scaffold `apps/mobile` with Expo Router (TypeScript):
     ```bash
     pnpm dlx create-expo-app@latest apps/mobile --template tabs
     ```
  2. Configure Metro (`metro.config.js`) for workspace resolution so `apps/mobile` imports `@trakex/design-tokens`, `@trakex/domain-utils`, `@trakex/schemas`, and `@trakex/api-client`.
  3. Store JWT/refresh tokens **only** in `expo-secure-store` (iOS Keychain / Android Keystore), never `AsyncStorage`.
  4. Add optional **Biometric App Lock** (`expo-local-authentication`) on app resume.
- **Done check:** App runs on Android/iOS emulator via `expo start`, logs in against `apps/api`, and switches all 3 Trakex themes live.

---

### Step 4.2 — Offline-First Local SQLite Sync Queue

- **Why it is used:** Makes expense logging instant and reliable even in subways, flights, or weak rural 4G.
- **What problem it solves:** Network timeouts cause failed logs, user frustration, and duplicate charges on retry.
- **How it will be useful:** Reads and writes hit local SQLite immediately (<10 ms); background sync reconciles cleanly with Postgres using `Idempotency-Key` + `updated_at` timestamps.
- **How it is implemented:**
  1. Install `expo-sqlite` + `drizzle-orm` (SQLite driver) + `@react-native-community/netinfo`.
  2. Maintain local tables: `local_transactions`, `local_categories`, and `sync_queue(id, entity, operation, payload_json, idempotency_key, attempts, status)`.
  3. On Save: write to `local_transactions` + enqueue row in `sync_queue` in a single SQLite transaction.
  4. On network reconnect or app foreground: drain `sync_queue` sequentially to `apps/api` sending `Idempotency-Key` header; mark synced or apply exponential backoff on transient `5xx`.
  5. Surface a subtle badge showing pending unsynced count.
- **Done check:** Enable Airplane Mode → add 3 transactions → kill & reopen app (all 3 remain visible) → turn Airplane Mode off → all 3 sync exactly once to Postgres.

---

### Step 4.3 — Push Notifications & Zero-Cost Mobile Builds

- **Why it is used:** Drives retention for Tripex invites, settlements, and daily spend reminders without paying for third-party push SaaS.
- **What problem it solves:** Users forget to log expenses or miss shared trip updates; cloud build quotas can block releases if unmonitored.
- **How it will be useful:** Free native push notifications + predictable release pipeline staying inside \$0 limits.
- **How it is implemented:**
  1. Use `expo-notifications` + **Expo Push API** (free wrapper around FCM/APNs). Store device tokens in `notif.device_tokens` with user opt-in preferences.
  2. Build cloud releases using **EAS Build Free** (15 Android + 15 iOS/month) and **EAS Update** (1,000 MAU free for JS-only fixes).
  3. When exceeding 15 Android builds/mo, run **local builds** (`eas build --local`) inside your machine or GitHub Actions for **\$0**.
- **Done check:** Sending a test notification from backend delivers to a physical Android/iOS device.

---

## Phase 5 — Tripex (Group Splits), Async Queues & R2 Storage

### Step 5.1 — Implement Tripex Domain & Smart Debt Simplification

- **Why it is used:** Delivers the planned `Tripex` tab ("Coming Soon" in `index.html`) as a cleanly isolated domain ready for microservice extraction.
- **What problem it solves:** Group trips involve messy multi-currency splits, unequal shares, and circular debts ("A owes B, B owes C, C owes A").
- **How it will be useful:** Computes the minimum number of transfers to settle any trip and optionally copies a user's personal share straight into their Ledger.
- **How it is implemented:**
  1. Create dedicated Postgres schema `tripex` with tables: `groups`, `group_members`, `group_expenses`, `expense_splits`, `settlements`.
  2. Store every expense's `amount_minor`, `currency`, and optional `fx_rate_to_base` snapshot at creation time (historical rates never mutate old trips!).
  3. Reuse `simplifyDebts()` from `packages/domain-utils` (same code runs on API for authority and on Web/Mobile for instant preview).
  4. When a user toggles *"Also track in personal Trakex"*, emit a `tripex.personal_share_recorded` event (handled asynchronously by `ledger`).
- **Done check:** A 4-person trip with unequal & equal splits produces mathematically balanced net sums (`sum(balances) === 0`) and minimal settlement transfers.

---

### Step 5.2 — Async Jobs via `pg-boss` + Transactional Outbox (\$0 Queue)

- **Why it is used:** Offloads slow/retryable work (analytics rollups, CSV/PDF exports, emails, push notifications, recurring transactions) off the HTTP request thread.
- **What problem it solves:** Sending emails or generating large PDFs inline slows API responses, causes timeouts on free tiers, and drops events if a server crashes mid-request.
- **How it will be useful:** Keeps API responses under 100 ms, guarantees at-least-once delivery, provides retries & dead-letter tracking, and costs **\$0** (runs inside your existing Postgres—no Kafka/SQS cluster needed yet!).
- **How it is implemented:**
  1. Install `pg-boss` (MIT open-source job queue backed by Postgres `SKIP LOCKED`).
  2. Create `ledger.outbox_events` and insert events inside the **exact same DB transaction** as the transaction write.
  3. A lightweight worker loop reads unprocessed outbox rows and enqueues jobs into `pg-boss`:
     - `analytics.update_rollups` → updates `daily_rollups`, `monthly_rollups`, `category_rollups`
     - `export.generate_csv` → streams rows to **Cloudflare R2** and emails a 24h signed URL via Resend
     - `notif.send_push` / `notif.send_email`
     - `recurring.materialize` → daily cron job inserting scheduled rent/salary entries
  4. *(Upgrade path at Phase 6)* Swap the `EventBus` adapter from `pg-boss` to **RabbitMQ / NATS / Redpanda** without changing business handlers.
- **Done check:** Creating a transaction triggers an async rollup update; triggering CSV export returns `202 Accepted` immediately and delivers a working R2 signed download link.

---

### Step 5.3 — Receipts & Attachments on Cloudflare R2 (\$0 Egress)

- **Why it is used:** Stores receipt photos and exported statements outside PostgreSQL using S3-compatible zero-egress storage.
- **What problem it solves:** Storing images/base64 inside Postgres blows through the 500 MB free limit immediately and destroys backup speed.
- **How it will be useful:** Keeps Postgres ultra-lean (millions of text rows fit in 500 MB) while offering **10 GB free storage** and **\$0 download bandwidth** on Cloudflare R2.
- **How it is implemented:**
  1. Client compresses photo (`expo-image-manipulator` / browser Canvas API to WebP, max ~200 KB).
  2. API issues a short-lived **pre-signed PUT URL** (S3 SDK pointed at R2 endpoint, max size + MIME enforced).
  3. Client uploads **directly to R2** (API never buffers file bytes, saving RAM!).
  4. Store only metadata (`object_key`, `mime`, `size_bytes`, `sha256`) in Postgres.
  5. *(Optional \$0 OCR)* Run open-source **Tesseract.js** in a Web Worker / Mobile or a background worker to pre-fill amount & merchant.
- **Done check:** Uploading a 200 KB receipt photo works without passing bytes through `apps/api`; deleting the transaction queues an R2 object delete.

---

## Phase 6 — Extract Microservices & Self-Hosted OSS Scaling

> **Only execute Phase 6 when triggered by real growth** (e.g., DB approaching 500 MB, >25K–50K MAU, analytics CPU starving writes, or multiple developers needing independent deploys).

### Step 6.1 — Deploy Coolify (Open-Source PaaS) on Free/Low-Cost VPS

- **Why it is used:** Replaces expensive managed platforms (AWS ECS/RDS/ElastiCache) with a self-hosted Heroku/Vercel-style UI on your own server.
- **What problem it solves:** Managed cloud microservices quickly cost \$300–\$1,000+/mo; Coolify gives SSL, Git push deploys, rolling restarts, Docker Compose, DB backups, and monitoring for **\$0 license cost**.
- **How it is implemented:**
  1. Provision **Oracle Cloud Always Free ARM** (2 OCPU / 12 GB RAM, 200 GB disk, 10 TB egress = **\$0/mo**) *or* a nominal **Hetzner / DigitalOcean VPS** (4 vCPU, 8 GB RAM ≈ **\$8–\$15/mo**).
  2. Install Coolify (one official install script) behind **Cloudflare DNS + SSL**.
  3. Deploy managed Docker services inside Coolify:
     - **PostgreSQL 16 + PgBouncer** (separate databases per service)
     - **Valkey** (replaces Upstash Redis with unlimited commands!)
     - **RabbitMQ** or **Redpanda** (replaces `pg-boss` when cross-service throughput demands it)
     - **Traefik** (auto-included by Coolify as API Gateway / reverse proxy)
     - **GlitchTip** (optional self-hosted Sentry-compatible error tracker)
- **Done check:** Coolify dashboard runs over HTTPS; Postgres + Valkey accessible only on private Docker network (no public DB port exposed).

---

### Step 6.2 — Peel Off Services One by One (Strangler Fig Pattern)

- **Why it is used:** Migrates safely from modular monolith to independent microservices with zero downtime.
- **What problem it solves:** Big-bang rewrites break production and delay features for months.
- **How it is implemented (recommended extraction order):**
  1. **`analytics-service` + Worker** — Heavy rollups, exports, and charts isolated from transaction writes. Route `/v1/analytics/*` in Traefik/Caddy.
  2. **`tripex-service`** — Independent feature velocity & group-split logic. Route `/v1/tripex/*`.
  3. **`notification-service`** — Isolates external email/push provider failures and rate limits.
  4. **`media-service`** — Isolates file signing & CPU-heavy Tesseract OCR jobs.
  5. **`ledger-service`** & **`category-service`** — Core high-availability write path (can even be rewritten in **Go** later if extreme RPS requires it).
  6. **`admin-service`** — Strictest security isolation.
- **Done check:** Shutting down `analytics-service` or `notification-service` leaves `POST /v1/transactions` working 100% normally (events queue up and catch up when the service restarts).

---

### Step 6.3 — Database Partitioning & Optional OLAP

- **Why it is used:** Keeps queries fast even with 100M+ transaction rows.
- **What problem it solves:** Very large single B-tree indexes eventually exceed RAM, causing disk thrashing and slow queries.
- **How it is implemented:**
  1. Partition `ledger.transactions` by `RANGE (spent_date)` (yearly or monthly partitions) once table size exceeds ~50M rows.
  2. Add a **Postgres read replica** for analytics/admin reads.
  3. If cross-user BI queries become slow, add open-source **TimescaleDB** (extension) or **ClickHouse** fed by the event bus.
- **Done check:** `EXPLAIN ANALYZE` shows **partition pruning** (only the requested month/year partition is scanned).

---

## Phase 7 — Production Quality, Load Testing & DR Drills

### Step 7.1 — Automated CI/CD Pipeline (`GitHub Actions`)

- **Why it is used:** Guarantees every PR is tested, linted, type-checked, and security-scanned before deployment.
- **What problem it solves:** Prevents regressions in money math, broken migrations, or accidental secret leaks.
- **How it will be useful:** Safe, frequent deployments with confidence across Web, Mobile, Admin, and Backend.
- **How it is implemented:** Add `.github/workflows/ci.yml`:
  1. `pnpm install --frozen-lockfile` (with `pnpm` store caching to conserve 2,000 free private min/mo)
  2. `pnpm turbo run lint typecheck test build`
  3. Run **Playwright** E2E tests (auth, add/edit/delete tx, pagination, theme switch, offline queue)
  4. Run **Gitleaks** (open-source secret scanner) on PRs
  5. Deploy changed apps/services only (using Turborepo `--filter=...[origin/main]`).
- **Done check:** Deliberately breaking a unit test or committing a fake API key blocks merge automatically.

---

### Step 7.2 — Load Testing (`k6` Open Source) & Disaster Recovery Drill

- **Why it is used:** Measures actual capacity limits *before* real users hit them and proves backups actually restore.
- **What problem it solves:** Untested assumptions ("I think it handles 1,000 users") and corrupted/untested backups discovered during an outage.
- **How it is implemented:**
  1. Write `infra/load-tests/ledger.js` using **k6** simulating mixed traffic: 70% dashboard/list reads, 25% transaction writes, 5% category/Tripex updates.
  2. Run against staging/local Docker stack (or Grafana Cloud Free k6 allowance) and record **p95 latency**, **error rate**, and **DB CPU/RAM**.
  3. Once per quarter, decrypt the latest R2 backup (`trakex-*.sql.gz.gpg`), restore into a fresh Postgres container, and verify row counts & checksums.
- **Done check:** Document baseline metrics (e.g., *"At 250 RPS on 1 VPS: p95 = 84 ms, 0% errors"*) and successful restore time (RTO < 30 min) in `docs/OPERATIONS.md`.

---

## Quick Decision Checklist Before Starting

1. **Stay on Supabase Auth in Phase 1–3?** *(Recommended: Yes — 50K MAU free, handles bcrypt/OAuth/MFA; wrap behind `AuthPort` so you can switch to Keycloak/Better-Auth later.)*
2. **Mobile stack?** *(Recommended: React Native + Expo — reuses `design-tokens`, `domain-utils`, `schemas`, `api-client`.)*
3. **First backend deployment target?** *(Recommended: Cloudflare Pages for Web/Admin + Oracle Cloud Always Free or Google Cloud Run for `apps/api`.)*
4. **Multi-currency schema from day one?** *(Recommended: Yes — adding `currency CHAR(3)` + `amount_minor BIGINT` in Step 0.1 costs zero now and saves a painful migration when launching Tripex.)*
