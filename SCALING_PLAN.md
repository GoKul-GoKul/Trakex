# Trakex — Open-Source & Free-Tier Scaling Plan (\$0 to Nominal Cost)

> **Goal:** Scale Trakex from a lightweight vanilla PWA backed by Supabase into a multi-client (**Web, Mobile, Admin**), **microservices-ready** platform while keeping infrastructure cost at **\$0/month** during launch & early growth and **nominal (\$5–\$25/mo)** for serious traffic—using **open-source, self-hostable tools** so you never get locked into expensive cloud bills.
>
> **Companion Execution Guide:** For step-by-step instructions (what each tool does, *why* it is used, *how* to implement it, *how* it helps, and *what problem* it solves), see [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

---

## Table of Contents

1. [Executive Summary & Current-State Audit](#1-executive-summary--current-state-audit)
2. [Bottlenecks & Security Gaps in the Current Codebase](#2-bottlenecks--security-gaps-in-the-current-codebase)
3. [Cost-Control Strategy: Open-Source + Free Tier First](#3-cost-control-strategy-open-source--free-tier-first)
4. [Target Architecture (Free-Tier Cloud & Self-Hosted OSS)](#4-target-architecture-free-tier-cloud--self-hosted-oss)
5. [Microservices Segmentation (Bounded Contexts)](#5-microservices-segmentation-bounded-contexts)
6. [Client Applications Architecture (Web, Mobile, Admin)](#6-client-applications-architecture-web-mobile-admin)
7. [Data, Caching & Messaging (Zero-Cost Stack)](#7-data-caching--messaging-zero-cost-stack)
8. [Free-Tier Quotas & Open-Source Tools Matrix](#8-free-tier-quotas--open-source-tools-matrix)
9. [Target Repository Structure (Monorepo)](#9-target-repository-structure-monorepo)
10. [Security, Privacy & Reliability Guardrails](#10-security-privacy--reliability-guardrails)
11. [Phased Scaling Roadmap & Trigger Metrics](#11-phased-scaling-roadmap--trigger-metrics)
12. [Cost Profile: \$0 → Nominal → Full Scale](#12-cost-profile-0--nominal--full-scale)
13. [Free-Tier Gotchas & Zero-Surprise-Bill Checklist](#13-free-tier-gotchas--zero-surprise-bill-checklist)

---

## 1. Executive Summary & Current-State Audit

Trakex is currently a clean, minimal **single-page Progressive Web App (PWA)** connected directly to **Supabase**.

| Layer | Current Implementation | Files |
| :--- | :--- | :--- |
| **Web Frontend** | Vanilla HTML5, CSS3 custom properties, ES modules, no build step, no TypeScript | `index.html`, `js/app.js`, `js/auth.js`, `js/trakex.js`, `js/trakex-ui.js` |
| **Styling / Theming** | 3 dynamic CSS themes (`teal-amber`, `royal-violet`, `crimson-gold`) persisted in `localStorage` | `styles/theme.css`, `styles/app.css`, `styles/trakex.css` |
| **PWA / Offline** | Service worker caching static images (`trakex-shell-v10`), network-first for app shell | `sw.js`, `manifest.webmanifest` |
| **Charts** | Zero-dependency inline SVG donut/pie & daily bar charts (capped at latest 14 active days) | `js/trakex.js` |
| **Auth** | Supabase Auth (bcrypt passwords) + username-to-email lookup RPC + remembered user in `localStorage` | `supabase/01_auth_and_users.sql`, `js/auth.js` |
| **Database** | Managed PostgreSQL with Row Level Security (RLS): `user_accounts`, `categories`, `transactions` | `supabase/01_auth_and_users.sql`, `supabase/02_categories_and_transactions.sql` |
| **Data Fetching** | Single-round-trip RPC `get_trakex_snapshot(p_start_date, p_end_date)` | `supabase/02_categories_and_transactions.sql` |
| **Admin Backend** | One Deno Edge Function handling `GET/POST/PATCH/DELETE` via `service_role` | `supabase/functions/admin-users/index.ts` |
| **Planned Features** | `Tripex` tab ("Coming Soon") for group trip expense tracking and smart split calculations | `index.html`, `js/trakex-ui.js` |
| **Localization** | `INR` (`en-IN`) formatting hardcoded; Tamil Thirukkural branding (`Noto Sans Tamil`) | `js/trakex.js`, `index.html` |

---

## 2. Bottlenecks & Security Gaps in the Current Codebase

| # | Area | Finding | Impact at Scale |
| :- | :--- | :--- | :--- |
| 1 | **Unpaginated RPC** | `get_trakex_snapshot` aggregates *all* matching rows with `jsonb_agg` and scans all user rows for `available_months`. The `"all"` preset starts at `2020-01-01`. | High DB CPU/egress, huge payloads, sluggish mobile UI. |
| 2 | **Admin list cap** | `admin-users/index.ts` calls `listUsers({ page: 1, perPage: 1000 })` and computes counts in memory. | Breaks silently past 1,000 users; no pagination, search, or audit trail. |
| 3 | **Global mutable categories** | `public.categories` allows *any* authenticated user to `INSERT` (`with check (true)`) into a shared table. | Spam, profanity, inconsistent names, no user customization. |
| 4 | **Username enumeration** | `public.resolve_login_email(p_username)` is granted to `anon` and returns the user's email directly. | Account enumeration and email harvesting without rate limits. |
| 5 | **Permissive CORS** | `admin-users/index.ts` sets `Access-Control-Allow-Origin: "*"`. | Any browser origin can call admin endpoints. |
| 6 | **Hardcoded config & CDN SDK** | `js/auth.js` embeds default URL/key and imports `@supabase/supabase-js@2` dynamically from `esm.sh` / `cdn.jsdelivr.net`. | CDN outage breaks login; no lockfile pinning; poor offline startup. |
| 7 | **Single currency & implicit TZ** | `INR` is hardcoded in `js/trakex.js`; `spent_date` defaults to DB `current_date` (UTC). | Off-by-one day bugs for IST users; blocks multi-currency Tripex. |
| 8 | **No offline write queue / idempotency** | Writes fail without internet; no client-generated `idempotency_key`. | Lost expenses on mobile networks; duplicate entries on retry. |
| 9 | **No automated backups on Free DB** | Supabase Free has no automated backups or PITR. | Risk of permanent data loss without a custom `pg_dump` job. |
| 10 | **Missing guardrails & docs drift** | No TS, tests, CI/CD, migration runner; `README.md` still references old emerald-gold theme / unbuilt transactions. | Slow onboarding and unsafe changes. |

---

## 3. Cost-Control Strategy: Open-Source + Free Tier First

The #1 cost trap when "scaling with microservices" is buying AWS EKS, RDS Multi-AZ, MSK Kafka, ElastiCache, and NAT Gateways before traffic exists (easily **\$500–\$2,500+/month** sitting mostly idle).

Trakex uses **3 strict cost rules**:

1. **Every component must be open-source or have a zero-lock-in protocol** (PostgreSQL, Redis API, S3 API, OpenAPI/REST, OpenTelemetry, Docker). You can run the **exact same code** on free-tier cloud today, a single \$0–\$10/mo VPS tomorrow, or Kubernetes at 1M users.
2. **Start with a Modular Monolith, split only when triggered.** Running 1 Docker container instead of 8 cuts RAM/CPU cost by ~80% while keeping identical code boundaries (`modules/` → `services/`).
3. **Prefer hard-capped free tiers (no auto-billing) or Always-Free VMs.** Use **Cloudflare Pages + R2 + Supabase/Neon + Upstash + PostHog + Grafana Cloud + GitHub Actions** for zero-dollar operation, then move to **self-hosted Coolify/Dokploy on Oracle Always Free (2 OCPU / 12 GB RAM) or a ~€4–€12/mo VPS (Hetzner / Contabo / DigitalOcean)** when you outgrow free limits.

---

## 4. Target Architecture (Free-Tier Cloud & Self-Hosted OSS)

```mermaid
flowchart TB
    subgraph Clients["Client Layer ($0 Hosting)"]
        Web["Web App\n(React + Vite PWA)\nCloudflare Pages"]
        Mobile["Mobile App\n(React Native + Expo)\nOffline SQLite"]
        Admin["Admin Portal\n(Isolated Subdomain)\nCloudflare Pages"]
    end

    subgraph Edge["Edge & Gateway ($0)"]
        CF["Cloudflare DNS / WAF / SSL / CDN"]
        GW["API Gateway / Reverse Proxy\n(Cloudflare Worker -> Caddy / Traefik / Kong OSS)"]
    end

    subgraph Backend["Backend Services (Modular Monolith -> Docker Microservices)"]
        AuthSvc["Auth & Profile Service\n(Supabase Auth / Keycloak / Better-Auth)"]
        LedgerSvc["Ledger & Transactions Service\n(Fastify / NestJS + Drizzle)"]
        CatSvc["Categories & Tags Service"]
        TripexSvc["Tripex Service\n(Groups, Splits, Settlements)"]
        AnalyticsSvc["Analytics & Export Service\n(Rollups + CSV/PDF)"]
        NotifSvc["Notification Service\n(Expo Push + Resend/Brevo)"]
        MediaSvc["Receipts & Media Service\n(Signed URLs + Tesseract OCR)"]
        AdminSvc["Admin & Audit Service\n(Paginated Ops + Flags)"]
    end

    subgraph Async["Messaging & Jobs ($0 / OSS)"]
        Queue["Cloudflare Queues / Upstash QStash\n-> RabbitMQ / Redpanda (Self-Hosted)"]
        Cron["GitHub Actions Cron / pg_cron\n(Recurring Tx, Backups, Digests)"]
    end

    subgraph Data["Data & Storage ($0 / OSS)"]
        PG[("PostgreSQL 16+\nSupabase Free (500MB)\nor Neon Free (1GB)\nor Self-Hosted PG + PgBouncer")]
        Redis[("Redis API\nUpstash Free (500k cmds/mo)\nor Self-Hosted Valkey")]
        Obj[("S3-Compatible Storage\nCloudflare R2 Free (10GB, $0 egress)\nor Self-Hosted MinIO")]
    end

    subgraph Obs["Observability & Ops ($0 / OSS)"]
        OTel["OpenTelemetry SDK"]
        Graf["Grafana Cloud Free\n(or Self-Hosted Grafana + Loki + Prometheus)"]
        PH["PostHog Free\n(1M events, 100k errors, Flags)"]
        Sentry["Sentry Free\n(or Self-Hosted GlitchTip)"]
        GHA["GitHub Actions\n(CI/CD + Nightly pg_dump -> R2)"]
    end

    Web & Admin --> CF --> GW
    Mobile --> GW
    GW --> AuthSvc & LedgerSvc & CatSvc & TripexSvc & AnalyticsSvc & MediaSvc & AdminSvc
    LedgerSvc & TripexSvc & AuthSvc --> Queue
    Queue --> AnalyticsSvc & NotifSvc & MediaSvc
    Cron --> PG & Queue & Obj
    Backend --> PG & Redis
    MediaSvc & AnalyticsSvc --> Obj
    Backend -.-> OTel --> Graf
    Clients -.-> PH & Sentry
    GHA -.-> PG & Obj
```

---

## 5. Microservices Segmentation (Bounded Contexts)

Each service is developed first as an isolated folder under `services/` (or `apps/api/src/modules/` in Phase 1) with its own **Postgres schema** (`auth`, `ledger`, `categories`, `tripex`, `analytics`, `admin`) and **no cross-schema SQL joins**. Extracting any module into its own container later requires minimal refactoring.

| Service | Replaces / Source | Owns Data | Key Responsibilities | Events Emitted |
| :--- | :--- | :--- | :--- | :--- |
| **`auth-service`** | `01_auth_and_users.sql`, `04_my_accounts_upi_and_cards.sql`, `js/auth.js`, `js/accounts.js` | `auth.users`, `auth.profiles`, `auth.user_upi_details` (encrypted), `auth.user_cards` | Email/username sign-in (**no public email lookup RPC**), MFA for admins, `timezone`, `theme`, **AES-256-GCM encrypted UPI ID** (via server-only key + user-bound AAD), and saved card nicknames (`bank_name` + `card_name`, no city/currency on users) | `user.registered`, `user.deleted` |
| **`ledger-service`** | `02_categories_and_transactions.sql` | `ledger.accounts`, `ledger.transactions`, `ledger.recurring_rules`, `ledger.idempotency_keys`, `ledger.outbox` | CRUD personal credit/debit, cursor pagination, integer minor units (`amount_minor`), idempotent offline sync, wallets | `transaction.created`, `transaction.updated`, `transaction.deleted` |
| **`category-service`** | `public.categories`, `get_or_create_category` | `categories.system_categories`, `categories.user_categories`, `categories.rules` | Curated read-only system categories + private user custom categories, auto color palette, keyword rules | `category.updated` |
| **`tripex-service`** | Planned `Tripex` tab | `tripex.groups`, `tripex.members`, `tripex.expenses`, `tripex.splits`, `tripex.settlements` | Group trips, invite links, equal/exact/%/share splits, min-transfer debt simplification, optional Ledger sync | `tripex.expense_added`, `tripex.settled` |
| **`analytics-service`** | Aggregation half of `get_trakex_snapshot` | `analytics.daily_rollups`, `analytics.monthly_rollups`, `analytics.category_rollups`, `analytics.budgets`, `analytics.export_jobs` | Fast pre-aggregated dashboards (<50ms), budgets, spending trends, async CSV/PDF export to R2 | `budget.threshold_reached`, `export.ready` |
| **`media-service`** *(Later)* | New | `media.attachments`, `media.ocr_jobs` | Pre-signed R2/MinIO uploads, compression, optional self-hosted **Tesseract** receipt OCR | `receipt.parsed` |
| **`notification-service`** | New | `notif.device_tokens`, `notif.preferences`, `notif.logs` | Expo Push (FCM/APNs), transactional emails (Resend/Brevo), reminders & digests | — |
| **`admin-service`** | `functions/admin-users/index.ts` | `admin.audit_logs`, `admin.settings` | Server-side paginated user search, role changes, immutable audit log, PostHog feature flags | `admin.action_logged` |

> **Zero-cost messaging trick:** Before adding RabbitMQ/Kafka, use a simple **Postgres `outbox_events` table** + **Cloudflare Queues / `pg_cron` worker** (or `pg-boss`, an open-source Postgres job queue). That gives reliable async jobs, retries, and DLQs with **\$0 extra infra**.

---

## 6. Client Applications Architecture (Web, Mobile, Admin)

### 6.1 Shared Monorepo Packages (`packages/*`)
- `packages/design-tokens` — Single source of truth for `teal-amber`, `royal-violet`, and `crimson-gold` palettes (compiles to CSS variables for Web and JS objects for React Native).
- `packages/schemas` — **Zod** validation schemas + **OpenAPI 3.1** specs shared across clients and backend.
- `packages/api-client` — Auto-generated TypeScript HTTP client (`openapi-typescript` / `orval`) with auth refresh and `Idempotency-Key` header support.
- `packages/domain-utils` — Pure TypeScript currency formatting (`Intl.NumberFormat`), minor-unit math (`bigint`/integer paise), timezone-safe `YYYY-MM-DD` helpers, and Tripex split-simplification algorithm.

### 6.2 Web App (`apps/web`) — **\$0 Hosted on Cloudflare Pages**
- **Stack:** React + Vite + TypeScript + Tailwind CSS + **TanStack Query** + **Zustand** + **Recharts** + `vite-plugin-pwa` (Workbox) + **Dexie.js** (IndexedDB offline queue).
- **Why:** Unlimited free bandwidth on Cloudflare Pages, instant global CDN, no SSR server needed, keeps Trakex's fast app-shell feel and Tamil font (`Noto Sans Tamil`) support via `i18next`.

### 6.3 Mobile App (`apps/mobile`) — **\$0 Build/Push Tooling**
- **Stack:** **React Native + Expo (TypeScript)** + `expo-sqlite` (Drizzle ORM local offline DB) + `expo-secure-store` + `expo-local-authentication` (Biometrics) + `expo-camera` + `victory-native` / `react-native-gifted-charts` + **Expo Push Notifications** (free wrapper around FCM/APNs).
- **Build Cost Control:** **EAS Build Free** allows 15 Android + 15 iOS cloud builds/month. For unlimited Android/iOS builds at \$0, run `npx expo run:android` / `eas build --local` on your own machine or in GitHub Actions.
- *(Alternative: **Flutter** — completely free & open source, strong UI, but cannot share TypeScript packages with Web/Backend.)*

### 6.4 Admin Portal (`apps/admin`) — **\$0 Isolated Cloudflare Pages Site**
- Deployed on a separate origin (e.g., `admin.trakex.example.com`) using **React + Vite + TanStack Table**.
- Enforces **RBAC + MFA**, server-side pagination, strict CORS, and audit log viewing.

---

## 7. Data, Caching & Messaging (Zero-Cost Stack)

| Capability | Phase 0–2 Free Cloud (\$0) | Phase 2–3 Self-Hosted OSS (\$0–\$12/mo VPS) | Phase 4 High Scale (When Revenue Justifies) |
| :--- | :--- | :--- | :--- |
| **Database** | **Supabase Free** (500 MB PG, 50K Auth MAU) *or* **Neon Free** (1 GB PG, scale-to-zero) | **PostgreSQL 16** + **PgBouncer** in Docker (on Oracle Always Free or Hetzner VPS) | Managed HA Postgres (partitioned) + Read Replicas |
| **Connection Pool** | Built-in Supavisor / Neon Pooler | **PgBouncer** (transaction mode, open source) | PgBouncer cluster / RDS Proxy |
| **Cache / Rate Limit** | **Upstash Redis Free** (250 MB, 500K cmds/mo) | **Valkey** (BSD open-source Redis fork) in Docker | Valkey/Redis Sentinel or Cluster |
| **Job Queue / Events** | **pg-boss** (in Postgres) or **Cloudflare Queues** (free tier) | **RabbitMQ** or **NATS JetStream** or **Redpanda** (OSS) | Redpanda / Apache Kafka |
| **Object Storage** | **Cloudflare R2 Free** (10 GB, \$0 egress) | **MinIO** (S3-compatible OSS) or keep R2 | Cloudflare R2 / AWS S3 |
| **Analytics / OLAP** | Postgres rollup tables (`daily_rollups`, `monthly_rollups`) | **TimescaleDB** (OSS PG extension) or **ClickHouse OSS** | ClickHouse Cluster |
| **OCR (Receipts)** | Client-side / **Tesseract.js** (zero API cost) | Self-hosted **Tesseract** / **PaddleOCR** Python worker | Cloud Vision / Document AI |
| **Backups** | GitHub Actions nightly `pg_dump` → **Cloudflare R2** | Automated `pgBackRest` / `wal-g` → **R2** | Managed PITR + cross-region backups |

> **Why R2 + Postgres + Valkey + OpenTelemetry is unbeatable:** All 4 use open/standard protocols (S3, SQL, RESP, OTLP). Switching from free cloud to self-hosted Docker or enterprise cloud is a **connection-string change**, not a rewrite.

---

## 8. Free-Tier Quotas & Open-Source Tools Matrix

*(Verified baseline quotas — always double-check vendor pricing pages before launching paid features.)*

| Layer | Free / Open-Source Tool | License / Cost | Free-Tier Allowance | Key Gotcha to Manage |
| :--- | :--- | :--- | :--- | :--- |
| **Monorepo** | **pnpm + Turborepo** | MIT / \$0 | Unlimited local | — |
| **Web / Admin Hosting** | **Cloudflare Pages** | Free Tier / \$0 | Unlimited bandwidth & requests, 500 builds/mo | 25 MiB max per static asset |
| **Edge Proxy / API** | **Cloudflare Workers** | Free Tier / \$0 | 100,000 req/day, 128 MB RAM | 10 ms CPU/invocation (use for proxy/light routes; heavy logic on Node container) |
| **Primary DB + Auth** | **Supabase** (OSS) | Apache 2.0 / \$0 | 500 MB DB, 50K Auth MAU, 500K Edge Fn calls, 5 GB egress | **Pauses after 7 days inactivity**; no free backups |
| **Alt Serverless DB** | **Neon Postgres** (OSS) | Apache 2.0 / \$0 | 1 GB/project, 100 CU-hrs/mo, instant branching | Scale-to-zero cold start (~1–2 s); 100 CU-hrs caps continuous runtime |
| **Always-Free VPS** | **Oracle Cloud (OCI)** | Always Free / \$0 | **2 ARM OCPUs + 12 GB RAM**, 200 GB block storage, 10 TB egress | Card required; ARM capacity scarcity; idle VMs reclaimed |
| **Serverless Containers** | **Google Cloud Run** | Free Tier / \$0 | 2M req/mo, 180K vCPU-s, 360K GiB-s, 1 GB egress (NA) | Card required; billing triggers past cap (set alerts!) |
| **Alt PaaS Backend** | **Render Free** | Free Tier / \$0 | 750 instance hrs/mo (0.1 CPU, 512 MB RAM) | Sleeps after 15 min (~50 s cold start); **free DB expires in 30 days** (don't use Render DB!) |
| **Redis Cache** | **Upstash Redis** | Free Tier / \$0 | 250 MB, 500K cmds/mo, 10 GB bandwidth | Hit rate limit? Cache categories in-memory + client |
| **Object Storage** | **Cloudflare R2** | Free Tier / \$0 | 10 GB/mo, 1M writes, 10M reads, **\$0 egress** | Best free storage for receipts & backups |
| **Event Queue** | **Cloudflare Queues** | Free Tier / \$0 | 10,000 queues, 128 KB msg, 24h retention | Or use `pg-boss` inside Postgres (zero extra vendor) |
| **Email** | **Resend** | Free Tier / \$0 | 3,000 emails/mo (100/day hard cap), 3 domains | Combine with **Brevo** (300/day) if needed |
| **Push Notifications** | **Expo Push / FCM / APNs** | MIT / \$0 | Unlimited FCM/APNs push delivery | Store tokens in `notif.device_tokens` |
| **Mobile Builds** | **Expo EAS Free** | MIT / \$0 | 15 Android + 15 iOS cloud builds/mo, 1K Update MAU | Use local builds / GitHub Actions if quota runs out |
| **Self-Host PaaS** | **Coolify** or **Dokploy** | OSS / \$0 | Unlimited apps, DBs, SSL, Git deploy on any VPS | Replaces Heroku/Render/ECS for \$0 license |
| **Reverse Proxy / GW** | **Caddy** or **Traefik** | OSS / \$0 | Auto Let's Encrypt HTTPS, routing, headers | Swap to **Kong OSS** only when complex plugins needed |
| **Product Analytics & Flags** | **PostHog** (OSS) | MIT / \$0 | **1M events**, **1M flag reqs**, **100K exceptions**, 5K replays/mo, unlimited seats | Hard cap on Free plan (no surprise bills!) |
| **Error Tracking** | **Sentry Free** *(or GlitchTip OSS)* | BSL / MIT / \$0 | 5K errors/mo, 1 user, 5M spans, 30d retention | Use **PostHog Error Tracking** (100K/mo free) or self-host **GlitchTip** for teams |
| **Metrics / Logs / Traces** | **Grafana Cloud Free** *(or Self-Hosted LGTM)* | AGPL / \$0 | 10K metric series, 50 GB logs, 50 GB traces, 500K k6 VUh, 14d retention | Hard-limited; no auto-billing |
| **CI/CD & Backups** | **GitHub Actions** | Free Tier / \$0 | Public repos: unlimited; Private: 2,000 min/mo | Cache `pnpm` store & Docker layers to save minutes |
| **Testing** | **Vitest, Playwright, Maestro, k6** | OSS / \$0 | Unlimited local & CI | — |
| **IaC** | **OpenTofu / Docker Compose** | MPL / Apache / \$0 | Unlimited | MPL alternative to HashiCorp Terraform |

> **Recommended \$0 Dream Combo to Start:**
> `Cloudflare Pages` (Web + Admin) + `Supabase Free` (Postgres + Auth) + `Cloudflare R2` (Backups + Receipts) + `Upstash Redis` (Cache/Rate Limits) + `Resend` (Email) + `PostHog` (Analytics + Flags + Errors) + `Grafana Cloud` (Logs/Metrics/k6) + `GitHub Actions` (CI/CD + Nightly Backups) + `Expo` (Mobile).
> **Total monthly cost: \$0.00.** (Add a custom domain at ~\$8–\$12/year when ready.)

---

## 9. Target Repository Structure (Monorepo)

```text
trakex/
├── apps/
│   ├── web/                     # React + Vite + TS PWA (Cloudflare Pages)
│   ├── mobile/                  # React Native + Expo iOS & Android
│   ├── admin/                   # Isolated Admin Portal (Cloudflare Pages)
│   └── api/                     # Phase 1–2 Modular Monolith (Fastify + Drizzle)
│       └── src/modules/         # Mirrors future standalone microservices!
│           ├── auth/
│           ├── ledger/
│           ├── categories/
│           ├── tripex/
│           ├── analytics/
│           ├── media/
│           ├── notifications/
│           └── admin/
├── services/                    # Phase 3+ extracted containers (one Dockerfile each)
├── packages/
│   ├── design-tokens/           # teal-amber, royal-violet, crimson-gold tokens
│   ├── schemas/                 # Shared Zod DTOs & OpenAPI specs
│   ├── api-client/              # Auto-generated typed client (web + mobile + admin)
│   ├── domain-utils/            # Money minor-unit math, TZ dates, split engine
│   └── telemetry/               # Shared OpenTelemetry + Pino JSON logger
├── infra/
│   ├── docker-compose.yml       # Local OSS stack: PG16, Valkey, MinIO, Mailpit, Grafana
│   ├── coolify/                 # Production VPS compose / Traefik configs
│   └── scripts/                 # Nightly pg_dump -> R2 backup & restore scripts
├── supabase/                    # Versioned SQL migrations & Edge Functions
├── .github/workflows/           # CI (lint/test/build), deploy, nightly backup
├── pnpm-workspace.yaml
└── turbo.json
```

---

## 10. Security, Privacy & Reliability Guardrails

- **Close current gaps first:** Remove public `resolve_login_email` lookup, restrict CORS on `admin-users`, paginate admin lists, isolate user-created categories from system templates, add `audit_logs` table.
- **Exact money math:** Store `amount_minor BIGINT` (e.g., `₹250.50` = `25050` paise) + `currency CHAR(3)` (`INR`) + optional `fx_rate_snapshot`. Never use JavaScript floating point for totals or splits.
- **Timezone accuracy:** Store UTC `created_at`/`updated_at`, explicit `DATE spent_date` calculated in user's IANA timezone (e.g., `Asia/Kolkata`), and `timezone` on `user_profiles`.
- **Idempotent offline writes:** Every mutation accepts `Idempotency-Key` (UUIDv7 from client) so mobile retries never duplicate expenses.
- **Zero free-tier data loss:** Run a **nightly GitHub Actions `pg_dump` compressed + GPG-encrypted upload to Cloudflare R2** (tested monthly with a restore drill to local Docker Postgres).
- **Admin protection:** Separate origin (`admin.*`), mandatory MFA (TOTP/Passkey), rate limiting (Cloudflare Turnstile free tier on auth forms), zero PII in logs or error trackers.
- **India DPDP Act / GDPR readiness:** Support one-click data export (JSON/CSV) and cascading account deletion (`user.deleted`).

---

## 11. Phased Scaling Roadmap & Trigger Metrics

| Phase | Target Scale | Architecture Change | Trigger to Move Next |
| :--- | :--- | :--- | :--- |
| **Phase 0: Harden** | Current (1–500 users) | Fix SQL pagination, categories, `resolve_login_email`, admin pagination, CORS, backups, bundle SDK | Ready to build Mobile & Tripex |
| **Phase 1: Monorepo & Web** | 500–5K MAU | `pnpm` + Turborepo, React/Vite PWA on Cloudflare Pages, isolated Admin Portal, shared packages | Need shared backend API / Mobile |
| **Phase 2: API + Mobile + Tripex** | 5K–25K MAU | Modular Monolith (`Fastify` + `Drizzle` + `pg-boss` + `Upstash Redis`), Expo Mobile App, Tripex module | Hitting 500 MB DB / 50K MAU / slow analytics / single-server CPU > 70% |
| **Phase 3: Self-Hosted OSS + Split** | 25K–150K MAU | Move backend + PG16 + PgBouncer + Valkey + RabbitMQ to **Coolify/Dokploy** VPS; extract `analytics`, `tripex`, `notifications`, `media` | Multiple squads, >100M tx rows, HA failover needed |
| **Phase 4: Full Microservices & HA** | 150K–1M+ MAU | Partition `transactions`, add read replicas + ClickHouse/TimescaleDB, Redpanda/Kafka, multi-node Docker Swarm or K3s/EKS | Sustained multi-region traffic & funded revenue |

> **Why K3s / Docker Swarm before AWS EKS?** When you finally need orchestration across 2–3 VPS nodes, **K3s** (lightweight CNCF Kubernetes) or **Docker Compose via Coolify** costs **\$0** for the control plane (vs ~\$73/mo just for an EKS control plane before any worker nodes!).

---

## 12. Cost Profile: \$0 → Nominal → Full Scale

*(Monthly infrastructure estimates excluding ~\$8–12/yr domain and Apple \$99/yr / Google \$25 one-time app store fees.)*

| Stage | Users (MAU) | Setup | Monthly Infra Cost |
| :--- | :--- | :--- | :--- |
| **Phase 0–2 (Free Cloud)** | Up to ~10K–25K | Cloudflare Pages + R2 + Supabase Free + Upstash Free + Resend Free + PostHog Free + Grafana Cloud Free + GitHub Actions | **\$0 / month** |
| **Phase 2.5 (Always-Free VPS)** | ~10K–50K | Cloudflare edge + **Oracle Cloud Always Free** (2 OCPU / 12 GB RAM) running Coolify + Postgres + Valkey + API + Workers | **\$0 / month** *(with card verification)* |
| **Phase 3 (Nominal Paid OSS)** | 25K–150K | Cloudflare edge/R2 + **1–2 Hetzner/DigitalOcean VPS** (4–8 vCPU, 8–16 GB RAM) running Coolify + Postgres/PgBouncer + Valkey + RabbitMQ + Backups | **\$10 – \$35 / month** |
| **Phase 3.5 (Managed Comfort)** | 100K–300K | Supabase Pro (\$25) or Managed PG + Hetzner App Servers + R2 + Resend Paid + PostHog Free/Usage | **\$50 – \$150 / month** |
| **Phase 4 (High Scale)** | 300K–1M+ | Multi-AZ Postgres + Read Replica + ClickHouse + Redpanda + K3s/EKS + Grafana/Sentry Paid | **\$400 – \$2,500+ / month** *(revenue-funded)* |

---

## 13. Free-Tier Gotchas & Zero-Surprise-Bill Checklist

1. **Prevent Supabase 7-day pause:** Schedule a lightweight GitHub Actions workflow (`cron: "0 6 */3 * *"`) or free UptimeRobot monitor to hit a cheap `/health` ping every 3 days.
2. **Never use Render's free PostgreSQL:** It deletes all data after 30 days. Use **Supabase Free**, **Neon Free**, or self-hosted **PostgreSQL 16** instead.
3. **Protect against Oracle ARM reclamation:** Always keep automated nightly backups to **Cloudflare R2** so even if a free VM is reclaimed, you can redeploy on a \$5 VPS in < 15 minutes via Coolify.
4. **Keep hard caps enabled:** PostHog Free and Grafana Cloud Free hard-stop instead of auto-billing. On GCP Cloud Run (if used), set a **\$5 budget alert** and keep `max-instances` low.
5. **Respect Cloudflare Worker CPU (10 ms):** Do **not** run bcrypt hashing, PDF generation, or heavy chart crunching in free Workers—run those in Node/Fastify or Postgres.
6. **Watch Supabase 500 MB DB & 5 GB egress:** Paginating `get_trakex_snapshot` and storing receipts in R2 (never as DB blobs/base64!) keeps Trakex inside 500 MB for **millions of text transactions**.
   - *Rough math:* 1 transaction row ≈ 200–300 bytes (including indexes) → **500 MB holds ~1.5–2 million transactions** (~5,000 active users logging 30 tx/month for a full year!).
7. **Watch GitHub Actions 2,000 private min/mo:** Cache `pnpm` dependencies, run heavy E2E/load tests only on PRs to `main`, and keep scheduled backups under 1 min/run.
