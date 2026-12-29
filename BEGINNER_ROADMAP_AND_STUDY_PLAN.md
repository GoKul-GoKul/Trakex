# Trakex — Beginner's Roadmap & Complete Study Plan

> **Start here if you are brand new to backend, cloud, mobile, and scaling.**
>
> You do **not** need prior knowledge of Docker, microservices, Redis, TypeScript, React, or servers. This guide explains every concept in **plain English**, maps out the **exact step-by-step roadmap from today's Trakex to a large-scale realtime app**, and gives you a **structured, free self-study plan** so you learn *only what you need, right when you need it*.

---

## How Your 3 Trakex Docs Fit Together

| Document | Read it when you want to know... |
| :--- | :--- |
| **`BEGINNER_ROADMAP_AND_STUDY_PLAN.md`** *(this file)* | **"What does all this mean, what order should I learn it in, and what should I study this week?"** |
| [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) | **"Give me the exact SQL, commands, folders, and done-checks to implement each phase."** |
| [`SCALING_PLAN.md`](./SCALING_PLAN.md) | **"What is the big-picture architecture, free-tier limits, and cost profile?"** |

---

## 1. First: A Reassuring Reality Check

Every senior engineer started knowing zero of these words. Big architectures look scary because you see **20 tools in one diagram**—but nobody builds all 20 at once.

Think of building Trakex like learning to drive and then becoming a mechanic:
- You already have a **working bicycle** (the current Trakex PWA in `index.html`, `js/`, `supabase/`).
- Next, you learn the **engine** (SQL, APIs, security).
- Then you upgrade to a **car** (React Web App + Mobile App + reliable database).
- Only *after* thousands of people want rides do you build a **bus fleet** (microservices, queues, caching, realtime servers).

> **The Golden Rule:** Use the **30 / 70 split** — spend **30%** of your time watching/reading tutorials and **70%** actually changing Trakex. Reading without building causes "tutorial hell."

---

## 2. Plain-English Dictionary (Restaurant & Real-Life Analogies)

Keep this section bookmarked. Whenever a word in the other two plans confuses you, look it up here.

| Term | Plain-English Meaning | Real-Life Analogy |
| :--- | :--- | :--- |
| **Frontend (Client)** | What the user sees & clicks (browser or phone app). | The **dining room & menu**. |
| **Backend (Server)** | Hidden computer code that checks rules, talks to the DB, and protects data. | The **kitchen** (customers don't walk inside!). |
| **API / REST API** | A structured set of URLs (`GET /transactions`, `POST /transactions`) clients use to ask the backend for data. | The **waiter** taking orders and bringing food. |
| **OpenAPI (Swagger)** | A written contract listing every URL, input, and output an API supports. | The **official printed menu**. |
| **Database (PostgreSQL)** | Software that permanently stores data in structured tables (rows & columns). | A **locked filing cabinet** with spreadsheets. |
| **Index** | A shortcut structure so the database finds rows fast without scanning every row. | The **index at the back of a textbook**. |
| **Cursor Pagination** | Loading 50 items at a time ("give me the next 50 older than X") instead of all 10,000 at once. | Reading **one chapter** of a book instead of carrying the whole library. |
| **RLS (Row Level Security)** | A Postgres rule saying "User A can only read rows where `user_id = A`." | A **locker key** that opens only your own locker. |
| **Minor Units (`amount_minor`)** | Storing `₹250.50` as integer `25050` paise instead of decimal `250.50`. | Counting **coins** so computers never make `0.1 + 0.2 = 0.30000000000000004` mistakes. |
| **TypeScript** | JavaScript with strict labels ("this variable is a number, not text"). | **Spell-check** that catches bugs *before* users run your app. |
| **React / Vite** | Tools to build UI out of reusable pieces (buttons, cards, charts) and package them cleanly. | Building with **LEGO blocks** instead of carving one giant stone. |
| **Monorepo (`pnpm` + `Turborepo`)** | One Git repository holding Web, Mobile, Admin, Backend, and shared helpers together. | One **toolbox** shared by all rooms in your house. |
| **Zod** | A tool that checks incoming data matches exact rules (e.g., `amount > 0`). | A **bouncer** checking IDs at the door. |
| **ORM (Drizzle)** | A TypeScript library that writes safe, typed SQL queries for you. | A **translator** between TypeScript and PostgreSQL. |
| **Hashing (`bcrypt`)** | One-way scrambling of passwords so nobody—not even admins—can read them. | Turning fruit into a **smoothie** (you can't un-blend it). |
| **JWT & Refresh Token** | A temporary digital pass proving who you are after logging in. | A **hotel keycard** that expires after checkout. |
| **CORS** | Browser security rule controlling which websites are allowed to call your API. | A **guest list** at the club door. |
| **Rate Limiting** | Capping how many requests one user/IP can send per minute. | A **ticket machine** preventing one person from hogging the counter. |
| **Idempotency Key** | A unique ID sent with every write so retrying after bad internet won't save it twice. | A **receipt stamp** ensuring you aren't charged twice if the card machine retries. |
| **Cache (Redis / Valkey)** | Ultra-fast temporary memory keeping frequently requested answers ready. | Keeping your **favorite mug on the desk** instead of walking to the cupboard every time. |
| **Object Storage (R2 / S3)** | Cheap cloud storage built for files/images/backups (not database rows). | A **warehouse** for big boxes (receipt photos), not the filing cabinet. |
| **Queue & Worker (`pg-boss`, RabbitMQ, Kafka)** | A to-do list for slow tasks (sending emails, creating CSVs, updating stats) handled in the background. | An **order ticket rail** in the kitchen so the cashier stays fast. |
| **Outbox Pattern** | Saving your data AND the background job in the *same* database transaction. | Writing the receipt and slipping the kitchen ticket together so neither gets lost. |
| **Realtime (WebSockets / SSE)** | Keeping a live open pipe so the server pushes updates to users instantly without refreshing. | A **phone call** (stays open) vs sending letters (refreshing the page). |
| **Modular Monolith** | One backend server cleanly organized into separate feature folders (Auth, Ledger, Tripex). | One **supermarket** with clearly separated aisles. |
| **Microservices** | Splitting those aisles into separate mini-servers that run and scale independently. | A **shopping mall** of independent stores. |
| **Docker / Container** | Packages your app + exact runtime + settings so it runs identically everywhere. | A **shipping container** that fits on any ship, train, or truck. |
| **Reverse Proxy / API Gateway (Traefik / Caddy)** | Single front door that handles HTTPS and routes `/api/tripex` → Tripex server. | A **building receptionist** directing visitors to the right floor. |
| **CI/CD (GitHub Actions)** | Robots that auto-test and auto-deploy your code every time you push to GitHub. | An **automated factory quality check** before shipping. |
| **Observability (Logs, Metrics, Traces)** | Seeing *what* broke, *how slow* it is, and *why* in real time. | A **car dashboard** (speedometer, engine light, trip log). |
| **Load Testing (`k6`)** | Simulating thousands of fake users hitting your app to find where it breaks. | A **crash test** before selling the car. |
| **Partitioning & Read Replica** | Splitting huge DB tables by date + making read-only copies to handle heavy traffic. | Adding **extra checkout lanes** when the store gets busy. |

---

## 3. Master Visual Roadmap (Current State → Full-Scale Realtime App)

```mermaid
flowchart TD
    L0["Level 0 (Weeks 1-3): Foundations\nGit, Web/HTTP, JS, SQL Basics\nBuild: Fix Trakex docs + Phase 0 basics"]
    L1["Level 1 (Weeks 4-6): DB & Security\nIndexes, Pagination, RLS, CORS, Backups\nBuild: Complete Phase 0 (Safe Trakex)"]
    L2["Level 2 (Weeks 7-10): Modern Frontend\nTypeScript, React, Tailwind, Monorepo\nBuild: Phase 1-2 (Web PWA + Admin Portal)"]
    L3["Level 3 (Weeks 11-14): Backend APIs\nNode.js, Fastify, Drizzle, OpenAPI, Docker\nBuild: Phase 3.1 (Modular Monolith API)"]
    L4["Level 4 (Weeks 15-17): Speed & Ops\nRedis/Valkey, Rate Limits, Logs, PostHog, Grafana\nBuild: Phases 3.2-3.3 (Fast, Observed API)"]
    L5["Level 5 (Weeks 18-22): Mobile & Offline\nReact Native, Expo, SQLite Sync, Biometrics, Push\nBuild: Phase 4 (iOS/Android App)"]
    L6["Level 6 (Weeks 23-26): Realtime & Async\nWebSockets/SSE, pg-boss, Outbox, R2 Files\nBuild: Phase 5 (Live Tripex + Exports + Receipts)"]
    L7["Level 7 (Weeks 27-31): Microservices & VPS\nLinux, Coolify, Traefik, Split Services, RabbitMQ\nBuild: Phase 6 (Independent Services)"]
    L8["Level 8 (Weeks 32-36+): High-Scale Systems\nk6 Load Tests, Partitioning, Replicas, Redis Pub/Sub\nBuild: Phase 7 (100K+ Realtime-Ready Platform)"]

    L0 --> L1 --> L2 --> L3 --> L4 --> L5 --> L6 --> L7 --> L8
```

> **Pace yourself:** At **7–10 hours/week**, this is a **~9-month journey** from absolute beginner to building production-grade distributed apps. If you study 15–20 hrs/week, it takes ~4–5 months. **Don't rush**—every level unlocks something you can actually use and show off!

---

## 4. Understanding "Realtime" for Many Users (Simple Explanation)

Since you specifically asked about **many realtime users**, here is how realtime works in Trakex (for example, when 6 friends are on a trip in **Tripex** and everyone sees new expenses pop up live, or your laptop updates the instant you log a coffee on your phone):

| Approach | How It Works | Good For | Limit |
| :--- | :--- | :--- | :--- |
| **1. Polling** | App asks server *"Anything new?"* every 5 seconds. | Beginner MVPs, rare updates. | Wastes bandwidth & DB calls with 10K users. |
| **2. Server-Sent Events (SSE)** | One-way live stream from server → browser/app. | Live dashboard totals, notifications, export progress. | Great & simple over standard HTTP! |
| **3. WebSockets** | Two-way open pipe (client ↔ server). | Tripex group live updates, chat/comments, live presence. | Needs extra care when scaling past ~10K open connections. |
| **4. Managed Realtime (Supabase Realtime)** | Built-in WebSockets pushing Postgres changes for you. | Phase 0–2 live updates with zero server code! | Free tier: **200 concurrent connections** / 2M msgs/mo. |

**How you scale realtime to 10,000–100,000+ simultaneous users:**
- **1 server can't hold every connection forever** (RAM/file descriptors fill up).
- You run **multiple Realtime/API server instances** behind a load balancer (Traefik / Cloudflare / Nginx).
- **The trick: Redis/Valkey Pub/Sub** (or NATS/Redpanda):
  - Friend A is connected to **Server 1** and adds `"₹1,200 Dinner"`.
  - Server 1 saves to Postgres and **publishes** `"tripex:group_42 -> new expense"` to **Redis Pub/Sub**.
  - **Server 2** and **Server 3** receive that message instantly and push it down the WebSocket to Friends B, C, D, and E.
- You learn the basics of this in **Level 6** and the multi-server scaling version in **Level 8**.

---

## 5. Complete Step-by-Step Study & Build Roadmap

---

### Level 0 — Web & Coding Foundations (Weeks 1–3)
**Maps to:** Getting ready for [Phase 0](./IMPLEMENTATION_PLAN.md#phase-0--harden-current-trakex-fix-bottlenecks--security-first)

- **What you will learn:**
  - **Git & GitHub:** commits, branches, pull requests, `.gitignore`, never committing secrets/keys.
  - **How the Web works:** DNS, URLs, HTTP (`GET`, `POST`, `PATCH`, `DELETE`), status codes (`200`, `201`, `400`, `401`, `403`, `404`, `429`, `500`), JSON.
  - **Modern JavaScript:** `let/const`, arrow functions, `map/filter/reduce`, `async/await`, `try/catch`, `fetch`, ES modules (`import/export`).
  - **SQL Basics:** `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `WHERE`, `ORDER BY`, `LIMIT`, `JOIN`, `GROUP BY`.
- **Hands-on Trakex project:**
  - Create a git branch (`git checkout -b learn/phase-0`) and read through your own files: `js/trakex.js`, `supabase/01_auth_and_users.sql`, and `supabase/02_categories_and_transactions.sql`.
  - Update `README.md` so it matches what Trakex currently does.
  - Practice 10 SQL queries directly in Supabase's **SQL Editor** (e.g., sum your debits by category).
- **Best Free Resources:**
  - *The Odin Project — Foundations* (free, hands-on)
  - *MDN Web Docs — HTTP Overview & JavaScript Guide*
  - *SQLBolt* (interactive SQL lessons, ~2 hours total!)
- **Ready to move on when:** You can explain what happens when you tap **Save** on a transaction in Trakex (HTML form → JS `fetch` → HTTP `POST` → Supabase → Postgres row).

---

### Level 1 — Database Design, Security & Automated Backups (Weeks 4–6)
**Maps to:** Completing [Phase 0](./IMPLEMENTATION_PLAN.md#phase-0--harden-current-trakex-fix-bottlenecks--security-first) (Steps 0.1 → 0.5)

- **What you will learn:**
  - **Database design:** Primary keys (`uuid`), foreign keys, normalization, `soft deletes` (`deleted_at`), `amount_minor` (integer paise), timezones (`UTC` vs `Asia/Kolkata`).
  - **Performance basics:** B-tree indexes, `EXPLAIN ANALYZE`, keyset/cursor pagination vs `OFFSET`.
  - **Security essentials:** Password hashing vs encryption, authentication vs authorization, Row Level Security (RLS), CORS, username enumeration, audit logs.
  - **Automation basics:** YAML syntax, GitHub Actions scheduled jobs (`cron`), encrypted backups (`pg_dump` + `gpg`) to Cloudflare R2.
- **Hands-on Trakex project:**
  - Execute **Phase 0** of [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md):
    1. Run `supabase/03_scaling_and_security.sql` (cursor pagination + `amount_minor` + `idempotency_key` + private user categories).
    2. Build `auth-login` Edge Function & lock down `resolve_login_email`.
    3. Paginate `admin-users/index.ts`, restrict CORS, add `admin_audit_logs`.
    4. Set up free Cloudflare R2 + GitHub Actions nightly backup & test restoring it once!
- **Best Free Resources:**
  - *Use The Index, Luke!* (first 2 chapters on why indexes work)
  - *Supabase Docs — Row Level Security & Edge Functions*
  - *OWASP Top 10 (skim A01 Broken Access Control & A07 Auth Failures)*
  - *GitHub Actions Quickstart Docs*
- **Ready to move on when:** Your current Trakex handles 500+ test transactions cleanly via pagination, blocks unauthorized origins, and backs up automatically every night to R2.

---

### Level 2 — TypeScript, React, Tailwind & Monorepo (Weeks 7–10)
**Maps to:** [Phase 1](./IMPLEMENTATION_PLAN.md#phase-1--monorepo--local-open-source-dev-stack) & [Phase 2](./IMPLEMENTATION_PLAN.md#phase-2--modern-web-app--isolated-admin-portal-0-cloudflare-pages)

- **What you will learn:**
  - **Node.js & package managers:** `npm` vs `pnpm`, `package.json`, lockfiles, why bundlers (`Vite`) beat CDN imports.
  - **TypeScript basics:** primitive types, interfaces/types, generics, union types (`'credit' | 'debit'`), strict mode.
  - **React fundamentals:** components, props, state (`useState`), effects (`useEffect`), lists/keys, custom hooks.
  - **Modern app state:** Server state (**TanStack Query**) vs UI state (**Zustand**), form validation (**Zod**).
  - **Styling & Charts:** **Tailwind CSS**, CSS custom properties (your 3 Trakex themes), **Recharts**.
  - **PWA & Offline storage:** Service Workers (`vite-plugin-pwa`), browser **IndexedDB** (`Dexie.js`).
  - **Monorepo basics:** `pnpm workspaces` + `Turborepo` shared packages (`design-tokens`, `domain-utils`, `schemas`).
- **Hands-on Trakex project:**
  - Create the monorepo & extract your 3 themes into `packages/design-tokens` and money/date helpers into `packages/domain-utils`.
  - Rebuild the Welcome, Auth, Spends, and Charts screens in `apps/web` and deploy **free on Cloudflare Pages**.
  - Move the Admin Dashboard into a separate `apps/admin` Cloudflare Pages site.
- **Best Free Resources:**
  - *Total TypeScript — Beginners TypeScript Tutorial* (free interactive!)
  - *React.dev Official Interactive Tutorial* (the best React resource on the internet)
  - *Tailwind CSS Docs* & *TanStack Query Practical Guide (TkDodo's blog)*
- **Ready to move on when:** You have `apps/web` and `apps/admin` live on Cloudflare Pages, switching all 3 themes, working offline with IndexedDB, and passing unit tests (`Vitest`) on `domain-utils`.

---

### Level 3 — Backend API Engineering & Docker Basics (Weeks 11–14)
**Maps to:** [Phase 3 — Step 3.1](./IMPLEMENTATION_PLAN.md#step-31--build-appsapi-with-fastify--drizzle--openapi)

- **What you will learn:**
  - **Docker basics:** Images vs Containers, `Dockerfile`, `docker-compose.yml`, volumes, ports, `.env` files (stop saying "it works on my machine!").
  - **Backend architecture:** Controllers/Routes → Services (business logic) → Repositories (DB queries).
  - **Building APIs:** **Fastify** (routing, hooks/middleware, error handling), **Zod** request validation, **OpenAPI** auto-docs, **Drizzle ORM** SQL queries & migrations.
  - **Clean Modularity:** Splitting `apps/api/src/modules/` into `auth`, `ledger`, `categories`, `analytics`, `admin` (future microservices!).
  - **Reliability fundamentals:** Idempotency keys, transactions (`BEGIN`/`COMMIT`/`ROLLBACK`), unit vs integration testing.
- **Hands-on Trakex project:**
  - Run `infra/docker-compose.yml` locally (Postgres 16, Valkey, MinIO, Mailpit).
  - Build `apps/api` with CRUD + paginated transactions + OpenAPI spec.
  - Auto-generate `packages/api-client` and switch `apps/web` to talk to `apps/api` instead of direct Supabase RPCs.
  - Containerize `apps/api` with a `Dockerfile` and deploy free on **Google Cloud Run** or **Render Free** (or Oracle Free).
- **Best Free Resources:**
  - *Docker Official "Get Started" Workshop*
  - *Fastify Getting Started Docs* & *Drizzle ORM PostgreSQL Guide*
  - *Full Stack Open (University of Helsinki)* — Part 3 (Node/Backend) & Part 13 (Relational DBs)
- **Ready to move on when:** You can start your entire local backend stack with one `docker compose up` command and test every endpoint in Swagger UI (`localhost:3000/docs`).

---

### Level 4 — Performance, Auth Deep Dive & Observability (Weeks 15–17)
**Maps to:** [Phase 3 — Steps 3.2 & 3.3](./IMPLEMENTATION_PLAN.md#step-32--add-upstash-redis-caching--rate-limiting-0)

- **What you will learn:**
  - **Caching strategies:** Cache-aside, TTL (expiration), cache invalidation (*"one of the two hard things in CS"*), Redis/Valkey basics (`GET`, `SET`, `EX`, `DEL`).
  - **Traffic protection:** Rate limiting algorithms (sliding window / token bucket), IP vs user limits, Cloudflare Turnstile.
  - **Auth deep dive:** Access JWT vs Refresh Token rotation, `HttpOnly` cookies vs `Authorization` header, MFA (TOTP), RBAC.
  - **The 3 Pillars of Observability:**
    - **Logs** (`pino` structured JSON) — *what happened*
    - **Metrics** (Prometheus / Grafana) — *how many / how fast*
    - **Traces** (OpenTelemetry) — *which step of the request was slow*
  - **Product analytics & feature flags:** **PostHog** (error tracking, events, safe rollouts).
  - **Transactional email:** SPF/DKIM basics, **Resend** API.
- **Hands-on Trakex project:**
  - Connect **Upstash Redis Free** (Valkey locally) to cache categories & monthly summaries + rate-limit `/v1/auth/*`.
  - Add `pino` logs, **PostHog** feature flag (`tripex_enabled`) + error tracking, and **Grafana Cloud Free** metrics.
- **Best Free Resources:**
  - *Redis University — RU101 (free)*
  - *OpenTelemetry Concepts Docs*
  - *JWT.io Introduction*
- **Ready to move on when:** You can prove a cached API call is faster (`X-Cache: HIT`), spam triggers `429`, and an intentional crash shows up in PostHog/Grafana with a request trace ID.

---

### Level 5 — Mobile App & Offline-First Engineering (Weeks 18–22)
**Maps to:** [Phase 4](./IMPLEMENTATION_PLAN.md#phase-4--mobile-app-react-native--expo-offline-first)

- **What you will learn:**
  - **React Native vs React Web:** `View`/`Text`/`FlatList` (no `div`/`p`), Flexbox layout on mobile, touch targets, safe areas, platform differences (iOS vs Android).
  - **Expo Ecosystem:** Expo Router (file-based navigation), `expo-secure-store`, `expo-local-authentication` (Face ID/Fingerprint), `expo-camera`, **EAS Build**.
  - **Offline-first architecture:** Local SQLite DB (`expo-sqlite`), **Outbox Sync Queue**, conflict resolution (`updated_at` / last-write-wins), retry with exponential backoff.
  - **Mobile Push Notifications:** How APNs (Apple) & FCM (Google) work via **Expo Push API**.
- **Hands-on Trakex project:**
  - Build `apps/mobile` sharing `design-tokens`, `domain-utils`, `schemas`, and `api-client` from your monorepo!
  - Implement offline-first add/edit/delete using local SQLite + `sync_queue` with `Idempotency-Key`.
  - Add biometric lock + test push notification to your own phone.
- **Best Free Resources:**
  - *Expo Official Tutorial ("Create your first app")*
  - *React Native Core Components Docs*
  - *Local-First Software article (Ink & Switch — conceptual gem)*
- **Ready to move on when:** Turning on Airplane Mode, logging 3 expenses, restarting the app, and reconnecting syncs all 3 cleanly with **zero duplicates**.

---

### Level 6 — Realtime, Tripex (Group Splits) & Async Queues (Weeks 23–26)
**Maps to:** [Phase 5](./IMPLEMENTATION_PLAN.md#phase-5--tripex-group-splits-async-queues--r2-storage)

- **What you will learn:**
  - **Graph / Algorithm basics (practical!):** Greedy debt simplification (`simplifyDebts`) — balancing who owes whom.
  - **Multi-currency accounting:** Base currency, FX snapshot rates, rounding residuals (who gets the extra 1 paisa when splitting ₹100 by 3!).
  - **Async messaging & background jobs:** Message queues, workers, retries, Dead-Letter Queues (DLQ), **Transactional Outbox Pattern**, **`pg-boss`**.
  - **Direct File Uploads:** Pre-signed URLs so clients upload images straight to **Cloudflare R2** (saving server RAM/bandwidth).
  - **Realtime protocols:** **SSE** vs **WebSockets** (`@fastify/websocket` / Socket.IO / Supabase Realtime), heartbeats/reconnects, room/channel authorization (`tripex:group:{id}`).
- **Hands-on Trakex project:**
  - Ship **Tripex** on Web & Mobile behind the `tripex_enabled` feature flag.
  - Add **realtime group updates** (SSE or WebSockets) so when Friend A adds an expense in Tripex, Friend B's screen updates instantaneously!
  - Add `pg-boss` workers for async analytics rollups, CSV statement exports (stored in R2), and email/push invites.
  - Add receipt photo upload directly to Cloudflare R2.
- **Best Free Resources:**
  - *MDN — Using Server-Sent Events & WebSockets API*
  - *Cloudflare R2 Presigned URLs Docs*
  - *pg-boss GitHub README*
- **Ready to move on when:** Two browsers logged in as different Tripex members see new shared expenses **live without refreshing**, and CSV export runs in the background delivering an R2 download link.

---

### Level 7 — Linux, Self-Hosting, Reverse Proxies & Microservices (Weeks 27–31)
**Maps to:** [Phase 6](./IMPLEMENTATION_PLAN.md#phase-6--extract-microservices--self-hosted-oss-scaling)

- **What you will learn:**
  - **Linux server basics:** SSH keys, `ufw` firewall, `systemd`, disk/RAM/CPU inspection (`htop`, `df -h`, `free -m`), never exposing DB ports publicly.
  - **Networking basics:** IP addresses, ports, DNS (`A`/`CNAME`), TLS/HTTPS certificates (Let's Encrypt), private Docker networks.
  - **Reverse Proxy / API Gateway:** **Traefik** or **Caddy** routing paths to different containers.
  - **Microservices trade-offs:** Network latency, partial failure, circuit breakers/timeouts, distributed tracing correlation IDs, **Strangler Fig Pattern** (peeling off one service at a time).
  - **Dedicated message broker:** **RabbitMQ** (queues/routing keys) vs **Redpanda/Kafka** (event streams/replay).
  - **Connection Pooling:** Why Postgres hates 500 open connections & how **PgBouncer** fixes it.
- **Hands-on Trakex project:**
  - Set up **Coolify** on **Oracle Cloud Always Free ARM** (or a cheap \$5–\$8 VPS).
  - Move Postgres 16 + PgBouncer + Valkey + RabbitMQ onto your server (keeping nightly R2 backups!).
  - Extract **`analytics-service`**, **`tripex-service`**, and **`notification-service`** into separate Docker containers behind Traefik.
  - Test **fault isolation**: stop `analytics-service` and confirm adding a transaction in `ledger-service` still works!
- **Best Free Resources:**
  - *Linux Journey* (free, bite-sized interactive lessons)
  - *Coolify Docs* & *Caddy/Traefik Quickstarts*
  - *RabbitMQ Official Tutorials (Tutorials 1–4)*
  - *Martin Fowler — Strangler Fig & Microservices Guide*
- **Ready to move on when:** Multiple independent Trakex containers run over HTTPS on your server, communicate via RabbitMQ/HTTP, and one service crashing does not take down the app.

---

### Level 8 — High-Scale System Design & Realtime at 100K+ Users (Weeks 32–36+)
**Maps to:** [Phase 7](./IMPLEMENTATION_PLAN.md#phase-7--production-quality-load-testing--dr-drills) & Enterprise Scale

- **What you will learn:**
  - **Scaling patterns:** Vertical vs Horizontal scaling, stateless servers, load balancing, **sticky sessions vs Redis Pub/Sub** for WebSockets.
  - **Database scaling:** Table partitioning (`RANGE` by `spent_date`), **Read Replicas**, replication lag, intro to OLAP (**TimescaleDB** / **ClickHouse**).
  - **Load testing & bottlenecks:** Running **k6** scripts, reading p50 / p95 / p99 latency (why *average* latency lies!), finding CPU vs I/O vs lock contention.
  - **Reliability engineering (SRE):** Backups & **Disaster Recovery drills** (RPO/RTO), SLIs/SLOs, zero-downtime DB migrations (*expand-and-contract*), blue/green deploys.
  - **Next-level orchestration (optional):** **K3s** (lightweight free Kubernetes) concepts: Pods, Deployments, Services, HPA (autoscaling), **Redpanda/Kafka** event replay.
- **Hands-on Trakex project:**
  - Write a **k6** test simulating 500–2,000 virtual users doing reads, writes, and live Tripex WebSocket connections.
  - Scale your Realtime/API service to **2 container replicas** sharing **Valkey Pub/Sub** and verify messages still flow between users connected to *different* replicas!
  - Partition `transactions` by year/month and confirm Postgres uses *partition pruning* (`EXPLAIN ANALYZE`).
  - Run a full **Disaster Recovery drill**: spin up a fresh DB and restore from R2 backup while timing yourself.
- **Best Free Resources:**
  - *System Design Primer (GitHub — free classic)*
  - *k6 Official Learning Docs*
  - *Designing Data-Intensive Applications (DDIA)* by Martin Kleppmann *(the ultimate book once you've finished Level 5+!)*
  - *PostgreSQL Docs — Table Partitioning*
- **Ready to move on when:** You have measured numbers (RPS, p95 latency, max concurrent WebSockets), proven horizontal scaling with Redis Pub/Sub, automated CI/CD, and tested backups.

---

## 6. Recommended Weekly Study Schedule (~8 Hours/Week)

Works well alongside college or a full-time job:

| Day | Time | Focus |
| :--- | :--- | :--- |
| **Mon** | 1 hr | **Learn:** Read/watch 1 concept from your current Level (take brief notes in your own words). |
| **Tue** | 1 hr | **Build:** Apply yesterday's concept to a tiny piece of Trakex. |
| **Wed** | 1 hr | **Learn:** Read docs / do interactive exercise for the next concept. |
| **Thu** | 1 hr | **Build:** Continue coding + commit cleanly to Git. |
| **Fri** | 30 min | **Review:** Re-read errors you hit this week; write 3 lines in `docs/LEARNED.md`. |
| **Sat** | 2.5 hrs | **Deep Build:** Finish the Level's mini-project & run tests/done-check. |
| **Sun** | 1 hr | **Break / Explore:** Rest, or test your app like a real user & log ideas. |

---

## 7. Beginner Traps to Avoid

1. **Don't jump to Kubernetes, Kafka, or microservices on Day 1.** You'll spend 3 weeks fighting YAML files instead of learning how apps actually work.
2. **Don't copy-paste code you don't understand.** Whenever AI or a tutorial gives you code, ask: *"Explain each line in plain English and tell me what would break if I removed it."*
3. **Never test destructive queries on production data.** Use Docker local Postgres (Level 3+) or a test Supabase project/branch.
4. **Never store money as floating-point decimals or images in Postgres.** Integer minor units (`amount_minor`) + Cloudflare R2 from the start!
5. **Keep a `DEBUG_JOURNAL.md`.** Writing down *"Error → Why it happened → How I fixed it"* turns frustration into permanent skill 5× faster.
6. **Ship tiny ugly versions first.** A working plain button that saves to Postgres beats a gorgeous unfinished mockup.

---

## 8. Your Exact First 3 Actions Today

If you only do **3 things** after reading this file:

1. **Bookmark [SQLBolt](https://sqlbolt.com/)** and complete Lessons 1–6 (takes ~45 min) so `01_auth_and_users.sql` and `02_categories_and_transactions.sql` make complete sense.
2. **Open `js/trakex.js` and `supabase/02_categories_and_transactions.sql` side by side** and trace one click of *"Add New Transaction"* from the button → `createTransaction()` → `public.transactions`.
3. **Create a new Git branch (`git checkout -b phase-0-hardening`)** and start **Level 0 → Level 1** alongside Step 0.1 of [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

You've got a great real-world project—Trakex already solves a genuine problem, which makes it **10× better for learning** than random to-do list tutorials. Take it one level at a time!
