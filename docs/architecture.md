# SMART STOCK: System Architecture

## Purpose and design constraints

This is the proposed production architecture for a multi-user, multi-branch inventory system for small and medium businesses. It follows the kickoff stack: Vue 3 + TypeScript, Express + TypeScript + Sequelize, MySQL 8, Redis, Docker Compose and Nginx. REST resources live under `/api/v1`.

Core invariants:

1. Only the Inventory Application Service may change stock. Controllers, imports, scheduled jobs and UI actions call the same service.
2. An approved stock operation commits its document state, immutable ledger movements, balance changes, lot/serial changes and audit event in one MySQL transaction.
3. The ledger is append-only. Corrections use a separately authorized reversal transaction that references the original movements.
4. The server checks both action permission and warehouse scope on every request. Frontend route guards are for navigation and user feedback only.
5. Quantities and money use exact decimal arithmetic and MySQL DECIMAL; no JavaScript floating point arithmetic for persisted totals. Store currency as ISO code (initially THB).
6. Persist timestamps as UTC DATETIME(3); API timestamps are ISO 8601 UTC. Format dates in the browser using Asia/Bangkok.

## Runtime topology

~~~mermaid
flowchart LR
  Browser[Vue SPA: Vite, Router, Pinia] -->|HTTPS /api/v1 and static assets| Nginx[Nginx reverse proxy]
  Nginx -->|/api/v1| API[Express API]
  Nginx -->|SPA fallback| Web[Built frontend assets]
  API --> Modules[Modular application services]
  Modules -->|Sequelize transactions| DB[(MySQL 8 primary)]
  API -->|cache, rate limits, ephemeral coordination| Redis[(Redis)]
  Modules --> Jobs[Background jobs / outbox consumers]
  Jobs --> DB
  Jobs --> Redis
~~~

Production should keep MySQL and Redis on a private network; expose only Nginx. Development ports from the brief are 5173, 3000, 3306, 6379 and 8080. Compose should persist MySQL data, gate API readiness on health checks, and use non-secret environment configuration. Never use a destructive schema sync in place of reviewed migrations.

## Monorepo boundaries

~~~text
smart-stock/
  frontend/src/{app,assets,components,layouts,modules,router,services,stores,types,utils}
  backend/src/{config,modules,shared,models,migrations,seeders,jobs}
  nginx/
  scripts/
  tests/{unit,integration,e2e}
  docs/
~~~

Frontend module folders own their pages, feature components, API functions, types, and composables. Shared components contain cross-module primitives only. A single Axios client owns base URL, request ID, access-token attachment, refresh coordination and normalized errors. Pinia owns session and UI state; server data remains fetched through module services and is not treated as authoritative permission or inventory state.

Backend uses a modular monolith: one Express deployment and one MySQL database, with explicit modules and transaction boundaries. Each module exposes routes/controllers, Zod schemas, application services, repository/model access and DTO mappers. Controllers authenticate/validate/authorize, then invoke services; they do not contain business rules or write balances directly. Sequelize models use camelCase attributes mapped to snake_case SQL columns. Migrations are the schema source of truth.

Suggested backend modules:

| Module | Owns |
|---|---|
| identity | users, roles, permissions, sessions/refresh-token families, login history |
| catalog | products, images, categories, brands, suppliers, units, warehouses, locations |
| inventory | balances, lots, serials, immutable movements, costing and reconciliation |
| documents | shared document header/line lifecycle and numbering |
| stock-in / stock-out | receipt and issue commands, approval policies, source-specific fields |
| transfers | dispatch, in-transit quantities, receipt at destination |
| stock-count | snapshot, count lines, variance approval and adjustment posting |
| reporting | read-only aggregates, exports and dashboard queries |
| notifications | in-app notifications and future provider adapters |
| audit | append-only security and business audit events |
| platform | health, idempotency, settings, error handling, observability |

Use a shared document header/line model for common identifiers, warehouse, state, creator, approver and lifecycle timestamps; keep type-specific data and transition rules in their module. Do not force every document type into a generic JSON payload.

## Frontend shell, routes and permissions

Use a responsive admin shell with collapsible sidebar, top bar, breadcrumb, global search and notification center. Route groups follow Dashboard, Catalog, Inventory, Operations, Reports and Administration. Initial module route examples: `/dashboard`; `/products`, `/categories`, `/brands`, `/suppliers`, `/units`, `/warehouses`; `/inventory/balances`, `/inventory/movements`, `/inventory/reconciliation`; `/stock-in`, `/stock-out`, `/stock-transfers`, `/stock-counts`; `/reports/*`; `/users`, `/roles`, `/settings`.

Define route metadata as a required permission key plus optional warehouse context. A guard waits for `/auth/me`, verifies UI capability and redirects to an access-denied page; it never grants access. Hide actions the current user cannot perform, but always rely on backend checks. Use shared list patterns (server pagination, filters, sort, empty/loading/error states), document editor patterns (draft, validation summary, line editor, submit/approve confirmation), status badges and explicit THB/date formatters. Keep Thai and English strings in locale dictionaries, with Noto Sans Thai and light/dark themes.

## Authentication and authorization

- Access JWT is short lived (proposed 10 minutes), signed with a managed secret/key, and contains subject, token id, issued/expiry times and session version. It is not the source of current warehouse grants.
- Refresh token is opaque, high entropy, stored only as a hash in MySQL, and delivered by Secure, HttpOnly, SameSite cookie. Rotate on every refresh. Reuse of a rotated token revokes its token family and requires re-authentication. Logout revokes the current family and clears the cookie.
- Because refresh/logout use cookies, enforce Origin checking and CSRF token/header for state-changing cookie-auth requests. Access-token API calls use Authorization: Bearer.
- Authenticate, check account status, evaluate permission, then scope data and commands to authorized warehouse IDs from current grants. Reject a caller-supplied warehouse outside that scope (403); do not silently widen scope. SUPER_ADMIN is global. Other role grants are explicit and can be restricted to warehouses.
- RBAC permissions are stable strings such as `products.read`, `stock-in.approve`, `stock-out.approve`, `transfers.dispatch`, `counts.approve`, `reports.export`, `users.manage`. Roles bundle permissions; users may have multiple roles and warehouse grants. AUDITOR is read-only. ADMIN is bounded by its grants; WAREHOUSE_MANAGER acts only in assigned warehouses.
- Apply rate limits at Nginx/API and tighter limits to login/refresh. Use Helmet, strict CORS, Zod validation, safe file type/size allowlists, parameterized queries, secret management and redacted structured logs.

## Inventory data and posting model

The ledger records signed quantity deltas and valuation for each product/warehouse/location/tracking dimension. `inventory_balances` is a transactionally maintained projection, not an editable source of truth. A composite uniqueness rule covers product, warehouse, location and normalized lot/serial dimensions. MySQL nullable values need deterministic generated normalized key columns (or equivalent non-null sentinel keys) so uniqueness is enforced consistently.

Track products as NORMAL, LOT or SERIAL. LOT balances identify a lot with manufacture/expiry dates; SERIAL units have unique serial identity per product and state/location. NORMAL issues consume available receipt layers by FIFO. LOT issues use FEFO when expiry dates exist, then FIFO as a stable tie-breaker. SERIAL issues require explicit eligible serial selection. The server rejects expired/unavailable lots, wrong-warehouse serials, duplicate serials and stock below zero.

Use moving weighted-average cost by product and warehouse as the default valuation. On approved receipt, calculate the new average from prior quantity/value plus received quantity/value using DECIMAL precision. On issue, record the current average cost on ledger movements and reduce inventory value at that cost. Transfers preserve carrying cost from the source and do not create a gain/loss. Reversals post the exact inverse quantities and original valuation with a reference to the original movement; do not rewrite historical costs. Define precision/rounding policy before production (coordination decision below).

### Approval transaction (single MySQL transaction)

1. Authenticate and authorize the actor and warehouse scope.
2. Require a matching state transition and reject cancelled/already-posted documents.
3. Claim the idempotency key and lock the document row.
4. Lock affected balance rows in stable sorted key order; for new balance rows, rely on unique keys and retry duplicate-key/deadlock races safely.
5. Re-read stock and tracking dimensions inside the transaction. Reject insufficient stock, stale count snapshots, invalid serial/lot selection or duplicate posting.
6. Create immutable ledger movements, update balance projections and lot/serial state, update weighted-average valuation where applicable, transition the document and append audit/outbox rows.
7. Save the exact response against the idempotency record and commit. Any failure rolls everything back.

Use bounded deadlock retries with jitter only for recognized MySQL deadlock/serialization conflicts. Never retry business validation failures. For a retry of the same idempotency key and same request hash, replay the saved status/body; same key with a different hash returns 409. Enforce unique source-document/item posting constraints as a second line of defense. Reconciliation compares balance projections with ledger sums and reports discrepancies; it never silently repairs them. Repair is an audited adjustment workflow.

Transfers move stock through an in-transit state: dispatch posts TRANSFER_OUT at source and creates in-transit quantity/value; receipt posts TRANSFER_IN at destination, once, retaining carrying cost. Count creation captures system quantity and latest movement watermark per dimension. Approval verifies no movement changed the counted dimension after the snapshot (or requires a documented recount), then posts only the approved variance.

## Phases and architectural exit gates

| Phase | Modules / outcomes | Architecture gate before next phase |
|---|---|---|
| 1 Foundation | Monorepo, frontend/backend setup, MySQL/Redis/Compose/Nginx, migrations, auth, RBAC | Health checks and migration path work; access/refresh rotation, warehouse-scope denial and baseline automated tests verified |
| 2 Master Data | Products, categories, brands, suppliers, warehouses, locations, units | Uniqueness, soft deletion rules, pagination/filtering and warehouse grants are enforced server-side |
| 3 Inventory Core | Balances, ledger, stock-in/out, approval | Atomic post/rollback, idempotency, duplicate approval protection, no negative stock, ledger reconciliation |
| 4 Advanced Inventory | Transfers, counts/adjustments, LOT/SERIAL, barcode | Dispatch/receipt idempotency, stale-count protection, unique serial handling, FIFO/FEFO eligibility |
| 5 Dashboard & Reports | Dashboard, charts, reports, exports, notifications | Aggregates use real ledger/balance data, timezone boundary behavior is defined, export permissions apply |
| 6 Quality Assurance | Automated, security and performance review, docs, deployment preparation | Acceptance criteria below measured; no critical security issue; deployment readiness only, no deployment implied |

After each phase, run the authorized build, migrations and tests before advancing. Demo seed data belongs only to development and must create matching ledger and balances.

## Acceptance traceability

- Login and permission: identity module, refresh rotation, server-side RBAC and warehouse tests.
- Product create: catalog validation and unique SKU/barcode constraints.
- Receive/issue: stock document approval service, atomic ledger and balance update, no duplicate/negative posting.
- Transfer: source dispatch and destination receipt with in-transit accounting and duplicate protection.
- Count/adjustment: snapshot watermark, variance approval and adjustment ledger records.
- Complete history: immutable movement ledger and reversal flow.
- Dashboard/report export: database-backed read models with filters and export authorization.
- Mobile/desktop: responsive shell and end-to-end viewport coverage.
- Migration/Compose/tests: reviewed migrations, health checks, integration and e2e tests.
- No critical security issue: security review of authentication, CSRF, authorization, upload handling, audit and secrets.

## Decisions requiring coordination

Working defaults are used to keep implementation unblocked. Confirm with project owner and Data/Backend before production behavior or migrations are finalized:

1. **ID and API representation:** Data proposes BIGINT physical identifiers. Decide to expose decimal-string IDs publicly (safe from JavaScript precision loss) or use opaque UUIDs. Do not serialize BIGINT as unsafe JS numbers.
2. **Decimal policy:** approve quantity scale, unit-cost scale, valuation precision and currency rounding (working model: DECIMAL(20,6) quantities, DECIMAL(20,6) unit cost, DECIMAL(24,6) extended value, round display/THB settlement to 2 decimals using half-up).
3. **Transfer approval:** confirm whether manager approval is required before dispatch, and who may receive at destination. Working flow is draft → pending_approval → approved → in_transit → received.
4. **Stock-out allocation:** confirm whether FIFO is default for NORMAL and fallback/tie-break policy for LOT without expiry. Proposed default is FIFO; FEFO for expiring LOT, then FIFO.
5. **Count concurrency:** confirm whether inventory movements are blocked during count. Proposed non-blocking count with per-dimension movement watermark and mandatory recount/reject on stale approval.
6. **Document numbering:** confirm human-readable prefixes, reset scope and branch/year series. Sequence allocation is transactional and unique; gaps may occur only if external printing demands reservation.
7. **Refresh/session policy:** confirm access lifetime, absolute/idle refresh lifetime, concurrent device limit and reuse response. Proposed access 10 minutes, opaque rotating family, reuse revokes that family.
8. **File and export delivery:** confirm local/object storage, retention, size/type limits, and whether export jobs are synchronous or asynchronous. Private downloads must be authorized and audited.
9. **Status names / rejection:** approve exact enum spellings and whether rejected documents can be edited/resubmitted. API contract defines a working state machine.
10. **Dashboard date semantics:** define “today” by Asia/Bangkok midnight, converted to UTC boundaries for query; confirm metric definitions for low stock and inventory valuation.

## Operational and quality requirements

Expose `/api/v1/health` for liveness/readiness without secret details. Add request/correlation IDs, structured logs, metrics for latency, DB pool, queue lag, deadlocks, idempotency replay and reconciliation exceptions. Keep health data non-sensitive. Apply migrations forward-only and backup before schema changes. Use an outbox table to reliably dispatch notifications after commit; Redis is an optimization, never the durable ledger or approval authority.

Phase 6 release readiness means build, migration, unit/integration/e2e, concurrent-stock and security checks have actually passed. It does not authorize deployment.
