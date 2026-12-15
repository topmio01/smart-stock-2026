# Smart Stock phased test matrix

This matrix maps the project brief to tests owned by Sentinel. It is a plan, not evidence that any behavior exists or passes.

## Current state and gates

- `docs/api-contract.md` defines `/api/v1`, the `data`/`meta` and error envelopes, JWT plus rotating HttpOnly refresh-cookie behavior, CSRF requirements, six roles, warehouse scope, SKU/barcode conflicts (`409`), stock document lifecycles, idempotency keys, decimal strings, stale-count conflict (`409 COUNT_STALE`), overdraw (`422 INSUFFICIENT_STOCK`), serial uniqueness per product, and read-only reconciliation.
- `backend/src/routes/index.ts` wires health, auth, product and master-data routes, inventory, stock-in/out, transfer/count, dashboard, reports, and notifications. Contract tests inspect documentation and router registration; live HTTP acceptance remains separate.
- The backend package has a `test` script using Node's built-in `node:test` runner and installed `tsx` loader. Vitest, Supertest, and Playwright are not installed. The auth HTTP suite uses an in-memory auth-service stub and synthetic database settings, and never connects to MySQL or Redis. CORS is configured from `CORS_ORIGINS`; Compose passes that same plural variable. The test server exercises the Express app directly, not the Nginx proxy.
- Current authored/run evidence (2026-12-15): Phase 1 target 33/33; Phase 2 unit/contract 18/18; Phase 2 product/image live 7/7 and master-data live 13/13 (Sentinel-reported); backend full no-DB suite 63/63; Phase 4 unit/contract 14/14. Phase 5 read-only live 3/3 (Sentinel-reported). Playwright is not installed, so browser E2E is unauthored.
- Phase 2 master-data live acceptance in `backend/tests/integration/master-data-api.live.test.ts` covers categories, brands, suppliers, units, warehouses, and locations, including detail, pagination, invalid input, CRUD, duplicate handling, soft deletion, permissions, and warehouse scope. Latest runtime run passed all 13 tests; cleanup verified zero exact fixture rows and grants.
- A gated Phase 3 live integration suite is authored for least-privilege fixtures: ADMIN creates product fixtures, STOCK_STAFF creates/submits documents and reads only granted warehouses, and WAREHOUSE_MANAGER approves and reconciles. It covers idempotent create/approval replay, rejects staff approval and a second approval under a new key, verifies draft/submit have no stock effect, tests insufficient-stock rollback, SERIAL inbound inputs, warehouse-scoped reads, balance/ledger reconciliation, and exact cleanup. Atlas reports that the development seeder was run once on `smart-stock-local` with the opt-in demo flag and sample data applied; this was not independently verified here and must not be repeated for this checkpoint. The suite remains gated on migration `20261214000200-stock-document-item-serial-inputs`; Nexus reports the migration credential pair is not configured, so it is not applied. The suite uses no SUPER_ADMIN shortcut. Atomic rollback after a later failure and concurrency races remain untested.
- The Phase 3 live API suite is authored but not run; browser E2E remains unauthored. Stock-in/out routes are wired, and the reported demo seeder run is the role-fixture prerequisite. A fresh read-only query against `smart-stock-local.schema_migrations` found only `20261214000100-initial-schema`; the serial-input migration remains unapplied. Phase 4 route/validator contract checks pass, but transfer/count DB workflow acceptance, rollback/concurrency cases, and frontend workflow E2E remain outstanding.
- Use only this project's isolated test resources. Do not reset a database or touch another Compose project. Any eventual workflow suite must avoid persistent test data in shared development databases; use an explicitly provisioned disposable project test DB or unique fixtures with safe cleanup.

Run the Phase 1 gate independently with:

```sh
npm run test:phase1 --workspace=@smart-stock/backend
```

Run all acceptance checks, including later-phase route registration gaps, with:

```sh
npm test --workspace=@smart-stock/backend
```

Run the live Phase 2 products and image integration suite only when the `smart-stock-local` stack is already healthy and its seeded login rate limit permits sign-in. It reads the development demo password from the root `.env`, never logs it, and removes only products/images/files created by its unique `QA-P2-<run-id>` fixture.

```powershell
$env:SMART_STOCK_PHASE2_API_TESTS = 'true'
npm run test:phase2:api --workspace=@smart-stock/backend
Remove-Item Env:SMART_STOCK_PHASE2_API_TESTS
```

Run the Phase 2 master-data integration suite only after the natural login rate window permits two seeded logins. It creates unique rows for the five master-data resources and a location, then removes and verifies only its exact fixtures.

```powershell
$env:SMART_STOCK_PHASE2_MASTER_DATA_TESTS = 'true'
npm run test:phase2:master-data:api --workspace=@smart-stock/backend
Remove-Item Env:SMART_STOCK_PHASE2_MASTER_DATA_TESTS
```

The Phase 3 suite is staged but gated on an explicit database-migration confirmation. Run only after the additive serial-input migration is verified on `smart-stock-local`; it cleans only product/document IDs and idempotency keys returned/created by that run.

```powershell
$env:SMART_STOCK_PHASE3_API_TESTS = 'true'
$env:SMART_STOCK_SERIAL_INPUT_MIGRATION_CONFIRMED = 'true'
npm run test:phase3:api --workspace=@smart-stock/backend
Remove-Item Env:SMART_STOCK_PHASE3_API_TESTS
Remove-Item Env:SMART_STOCK_SERIAL_INPUT_MIGRATION_CONFIRMED
```

Latest verified outcomes (2026-12-15): Phase 1 target 33/33; Phase 2 unit/contract 18/18; Phase 2 product/image live 7/7 and master-data live 13/13 (Sentinel-reported with exact cleanup); backend full no-DB suite 63/63; Phase 4 unit/contract 14/14; Phase 5 read-only live 3/3 (Sentinel-reported). A read-only query against the running project DB found only `20261214000100-initial-schema` and no serial-input table; Phase 3 live workflow suite remains unrun pending the approved additive migration. Do not treat skipped or authored-only tests as passes.

```sh
npm test --workspace=@smart-stock/backend
```

The runner is an interim setup; add project-standard Vitest/Supertest/Playwright scripts when those packages and workspace setup are supplied.
## Phased coverage

| Phase | Suite | Required scenarios and assertions | Prerequisites / gate |
|---|---|---|---|
| 1. Foundation and access | Unit | Permission matrix for `SUPER_ADMIN`, `ADMIN`, `WAREHOUSE_MANAGER`, `STOCK_STAFF`, `AUDITOR`, and `VIEWER`; token parsing/expiry and role checks at boundaries. | Auth contract is defined; backend permission implementation and deterministic role fixtures are pending. |
| 1. Foundation and access | API integration | Successful/failed login; missing, malformed, expired, and valid JWT; refresh rotation; logout invalidation; `/auth/me`; forbidden writes for read-only roles; warehouse-scoped allow/deny. | Contract defines cookie/CSRF/JWT rules; deterministic role users and isolated test DB/Redis setup are pending. |
| 1. Foundation and access | E2E | Login, protected-route redirect, role-aware navigation, direct URL denial, logout, and session expiry/refresh behavior. | Running frontend/backend and stable accessible selectors. |
| 2. Master data | Unit + live API integration | Product create/read/update/delete; duplicate SKU/barcode conflicts; search/filter/pagination; invalid create; unauthorized create; allowed and denied warehouse-scoped balance reads. | Product API is wired and tested against current local seed. Archived-product uniqueness, other master-data CRUD, and browser E2E remain unverified. |
| 2. Master data | API integration + E2E | Unauthorized product writes rejected server-side; users see only permitted warehouse data; create product journey shows validation and duplicate errors. | API cases run; frontend workflow tests remain pending. |
| 3. Inventory core | Unit | Stock document state transitions, quantity rules, idempotency-key handling, decimal-safe quantity/money calculations. | Inventory service functions and state/error contract. |
| 3. Inventory core | API integration | Draft/submit/approve stock-in; idempotent create and approval replay; overdraw approval leaves balance and ledger unchanged; verify warehouse scoping, balance/ledger reconciliation, and SERIAL inbound inputs. | Executable live suite is authored and gated; serial-input migration must be confirmed applied and seeded granular permissions must match route guards before running. Reject/cancel paths remain to be added. |
| 3. Inventory core | API integration | Overdraw is rejected at approval; balance never becomes negative; rejected operation leaves document, balance, movements, and audit state consistent. | A contract-safe failure injection seam or constraint-backed late failure case is not documented. |
| 3. Inventory core | Integration/concurrency | Concurrent deductions from a known balance cannot oversell; concurrent duplicate approval produces at most one stock effect and one movement. Verify final balance against accepted quantities. | Idempotency and atomic approval rules are documented; isolated test data, DB concurrency support, and bounded timeout are pending. |
| 3. Inventory core | Integration | Rollback after a late transaction failure leaves no partial document-item, balance, movement, serial/lot, or audit writes. | A documented failure trigger/test seam or constraint-backed case that fails after transaction work begins. |
| 4. Transfers, counts, tracking | API integration | Transfer cannot target the same warehouse; approval/dispatch/receipt follow documented states; dispatch debits source and records in-transit quantity; receipt credits destination; duplicate dispatch/receipt has no second effect. | Contract defines `/stock-transfers`, full receipt lifecycle and in-transit posting; implementation and fixtures are pending. Partial receipt is explicitly unresolved. |
| 4. Transfers, counts, tracking | API integration | Wrong-warehouse users cannot read or mutate source/destination documents; unauthorized users are denied regardless of frontend visibility. | Contract defines permission plus warehouse checks; warehouse IDs produce 403, out-of-scope resources may return 404; fixture users are pending. |
| 4. Transfers, counts, tracking | API integration | Count captures system quantity; a movement after snapshot makes approval stale and blocks adjustment; a current count adjusts balance once and writes matching ledger evidence. | Contract defines movement watermark and 409 `COUNT_STALE`, plus ledger/balance endpoints; implementation and fixtures are pending. |
| 4. Transfers, counts, tracking | Unit + integration | Serial uniqueness is enforced within the documented scope; duplicate serial insertion is rejected atomically; serial status/location/history update exactly once through approved movement/transfer. | Contract defines serial uniqueness within product and authorized serial status/location/history; implementation and SERIAL fixtures are pending. |
| 5. Reconciliation and end-to-end | API integration | Reconciliation equals the balance derived from immutable movement ledger for product/warehouse/tracking dimensions; deliberately inconsistent fixtures are reported, not silently normalized. | Contract defines `GET /inventory/reconciliation` and ledger/balance/delta fields; test fixture and isolated DB setup are pending. |
| 5. Reconciliation and end-to-end | E2E | Role-specific journey from product setup through receipt, issue, transfer/count, and ledger/reconciliation views; verify blocked actions and displayed balances follow API results. | Stable frontend screens, selectors, seed/factory APIs, and all upstream phases. |

## Acceptance evidence map

- Auth and permissions: Phase 1 API + E2E suites, including unauthorized and wrong-warehouse assertions.
- Product create and duplicate protection: Phase 2 API suite.
- Stock-in/out, transfers, counts, and adjustments: Phase 3–4 API suites with database assertions.
- Overdraw, duplicate approval/receipt, and stale counts: Phase 3–4 negative and repeat-operation tests.
- Immutable stock history and reconciliation: Phase 3–5 balance/ledger equality assertions.
- Automated tests: actual per-suite command output, recorded separately from authored test files.

## Reporting rule

For every case, report one of: `authored`, `run-pass`, `run-fail`, or `blocked`. Never describe a staged or skipped test as passing. Keep endpoint paths, payloads, status codes, and expected error envelopes aligned with the published `/api/v1` contract; if the brief and contract differ, report the mismatch instead of weakening the assertion.

### Current QA checkpoint (2026-12-14)

| Area | Result | Evidence / notes |
|---|---|---|
| Phase 1 | 33/33 passed. | Milin reran `npm run test:phase1 --workspace=@smart-stock/backend` (29 unit/integration + 4 contract). |
| Phase 2 unit/contract | 18/18 passed. | Milin reran `npm run test:phase2 --workspace=@smart-stock/backend` (16 unit + 2 contract). |
| Phase 2 products/images live | 7/7 passed. | Prior verified `smart-stock-local` run; exact QA products/images cleanup was zero. Not rerun. |
| Phase 2 other master data live | 13 passed, 0 failed, 0 skipped. | `npm run test:phase2:master-data:api --workspace=@smart-stock/backend`; exact fixture cleanup verified zero remaining records/grants. |
| Backend full unit/contract suite | 63/63 passed. | Milin reran `npm test --workspace=@smart-stock/backend`; no DB-backed suite is included. |
| Phase 4 unit/contract | 14/14 passed. | Milin reran `npm run test:phase4 --workspace=@smart-stock/backend` (12 unit + 2 contract); transfer/count DB workflows remain unverified. |
| Phase 5 read-only live smoke | 3 passed, 0 failed. | After latest backend source reload, dashboard summary/series, all 13 report reads, and notifications GET passed with seeded SUPER_ADMIN. Logout returned 204; no business or notification state was changed. |
| Phase 3 live workflows | Not run. | Serial-input migration and append-only-ledger-safe cleanup remain gates; no Phase 3 movement rows were created or deleted. |
| Browser E2E | Not authored/run. | No Playwright/UI harness is installed in this workspace. |

#### Phase 2 master-data runtime gap

The latest backend passed detail reads, pagination defaults, invalid sort and payload validation, CRUD/search, duplicate master codes and location codes, warehouse scope, and soft-delete checks. All 13 tests passed. Exact fixture cleanup verified zero categories, brands, suppliers, units, warehouses, locations, and test warehouse grants.

#### Phase 5 runtime gap

After the latest backend source reload, dashboard summary/series, all 13 documented report reads, and `GET /api/v1/notifications` passed using the seeded `SUPER_ADMIN` account. The read-only suite logs out with 204; it did not change notification state or business data.

#### Test authorship and remaining gates

- Master-data validator unit coverage is included in both `test:phase2` and the full backend suite.
- Transfers/count validator unit coverage is included in `test:phase4` and the full backend suite.
- Phase 3 DB workflow tests remain authored but unrun until the serial-input migration is confirmed on `smart-stock-local` and cleanup preserves all append-only ledger/balance/serial/idempotency/audit rows.
- OpenAPI/contract assertions remain separate from live runtime evidence. A route declared in source or contract is not counted as a passing API test.
