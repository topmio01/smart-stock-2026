# SMART STOCK API Contract (proposed v1)

Base URL: `/api/v1`. JSON over HTTPS. Contract is the frontend/backend integration boundary; generated OpenAPI should mirror this document. All examples omit nonessential fields for readability.

## Shared conventions

### Request and response

- IDs are serialized as decimal strings, even though MySQL uses BIGINT, to avoid JavaScript precision loss. Clients treat IDs as opaque strings.
- Timestamps are ISO 8601 UTC strings, for example `2026-12-14T04:20:30.123Z`. The UI displays Asia/Bangkok time. Date-only values such as expiry are `YYYY-MM-DD`.
- Quantity and money fields are decimal strings, never JSON floating-point numbers. Initial API scale follows the pending policy in architecture.md; clients preserve strings and format at display boundaries.
- Enum values use the uppercase spelling shown below. Null is explicit where allowed; omitted optional filters mean “all visible within caller scope”.
- Lists use `data` plus `meta`; single resources and command results use `data`.

~~~json
{
  "data": [{ "id": "481", "sku": "NB-001", "name": "Notebook", "status": "ACTIVE" }],
  "meta": { "page": 1, "pageSize": 20, "totalItems": 1, "totalPages": 1, "sort": "createdAt:desc" }
}
~~~

List query parameters: `page` (default 1), `pageSize` (default 20, max 100), `sort` (allowlisted field and `asc|desc`), plus resource filters and `q`. Invalid sort/filter values return 400. Search is case-insensitive contains-match over documented fields only. Stable sorting appends `id` as a tie-breaker.

### Error envelope

~~~json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Available quantity is lower than requested quantity.",
    "details": [{ "field": "items[0].quantity", "reason": "available=2.000000" }],
    "requestId": "req_01J..."
  }
}
~~~

HTTP semantics: 400 malformed/invalid input; 401 missing/invalid/expired access token; 403 authenticated but permission or warehouse scope denied; 404 absent or out-of-scope resource (avoid leaking its existence); 409 state, uniqueness, idempotency-fingerprint, stale-version or business conflict; 422 valid shape that violates a business rule; 429 rate limit; 500 unexpected failure with no stack trace. Error details are safe and must not expose SQL, secrets or internal paths.

### Authentication and warehouse scope

Access token is a short-lived JWT returned by login and sent as `Authorization: Bearer <accessToken>`. Refresh token is an opaque rotating token in Secure, HttpOnly, SameSite cookie only. Never return refresh token in JSON or browser localStorage. Refresh/logout cookie requests check allowed Origin and a CSRF header/token. Backend re-evaluates current roles, account status and warehouse grants; UI route metadata is not authorization.

For warehouse-owned requests, include `warehouseId` in the path/query/body as defined by the resource. The API rejects out-of-scope warehouse IDs with 403 and returns only rows in the caller's grants. SUPER_ADMIN has global scope. A document's creator/approver/receiver actor IDs are derived from the authenticated user, not trusted from request JSON.

### Idempotency and concurrency

- Send `Idempotency-Key` (UUID/random high-entropy value, 8–128 chars) on resource-creating POSTs and all state-changing commands: submit, approve, reject, cancel, dispatch, receive, count approval, adjustment/reversal and import execution.
- Key scope is authenticated actor + HTTP method + normalized route. The server stores a request fingerprint and exact first response for at least 24 hours. Same key and same body replays the exact status/body; same key with a different body returns 409 `IDEMPOTENCY_KEY_REUSED`.
- A database uniqueness constraint on source document/line and movement type still prevents duplicate posting if a client uses a new key.
- Draft updates accept `version` (integer) from the latest representation. A stale version returns 409 `VERSION_CONFLICT` with current version; do not silently overwrite concurrent edits.
- Approval is atomic: revalidate permission/status, lock document and affected balance/tracking rows, verify stock/snapshot, write movements and balances, transition document and append audit in one DB transaction. Errors roll the whole operation back.

## Authentication

### `POST /auth/login` — public, rate limited

Request: `{ "email": "staff@example.com", "password": "..." }`.

200 response:

~~~json
{ "data": { "accessToken": "<short-lived JWT>", "expiresAt": "2026-12-14T04:30:00.000Z", "user": { "id": "17", "displayName": "Staff", "email": "staff@example.com", "roles": ["STOCK_STAFF"], "permissions": ["products.read", "stock-in.create"], "warehouseIds": ["3"] } } }
~~~

Sets refresh cookie. Invalid credentials and disabled accounts both return 401 `INVALID_CREDENTIALS`.

### `POST /auth/refresh` — refresh cookie + CSRF required

Request body `{}`. Rotates cookie and returns the same access-token/user shape as login. Reuse of a consumed token revokes that token family and returns 401 `REFRESH_REUSE_DETECTED`.

### `POST /auth/logout` — authenticated session + CSRF required

Request body `{}`. Revokes current refresh-token family, clears cookie, returns 204.

### `GET /auth/me` — authenticated

Returns `{ "data": { "id", "displayName", "email", "status", "roles": [], "permissions": [], "warehouseIds": [] } }` from current server state.

### Password and access administration

- `POST /auth/change-password` — authenticated; `{ "currentPassword": "...", "newPassword": "..." }`; returns 204 and revokes other refresh sessions.
- `POST /auth/reset-password` — administrative reset by policy; body `{ "userId": "17", "newPassword": "..." }`; `users.manage`, audit required. A public email reset flow requires a coordinated mail/token design and is not assumed by this contract.
- `GET /users`, `POST /users`, `GET /users/:id`, `PATCH /users/:id`, `POST /users/:id/roles`, `PUT /users/:id/warehouses`, `GET /roles`, `POST /roles`, `PATCH /roles/:id`, `GET /permissions`. Use standard list/single envelopes. Creation requires email, displayName and initial role assignment; generated password must be one-time/reset-required, never a shared default. Role payload: `{ "roleIds": ["2"], "warehouseIds": ["3"] }`. Permissions are policy-controlled; changing grants is audited.

## Master data

All lists are paginated, filtered, sorted and warehouse-scoped where relevant. Read requires `*.read`; create/update/activate requires corresponding `*.manage` permission. Mutable master records may be soft-deleted only if no active/historical reference would be broken; transaction-bearing products are archived/disabled, never hard deleted.

| Resource | Routes | Key fields / filters |
|---|---|---|
| Products | `GET/POST /products`, `GET/PUT /products/:id`, `DELETE /products/:id`, `GET /products/barcode/:barcode`, `GET /products/:id/balances`, `GET /products/:id/movements` | sku, barcode, name, description, categoryId, brandId, supplierIds, unitId, costPrice, sellingPrice, minimumStock, maximumStock, reorderPoint, trackingType (`NORMAL|LOT|SERIAL`), status (`ACTIVE|INACTIVE`); filters q/categoryId/brandId/status |
| Categories | `GET/POST /categories`, `GET/PATCH /categories/:id`, `DELETE /categories/:id` | code, name, parentId, description, status |
| Brands | `GET/POST /brands`, `GET/PATCH /brands/:id`, `DELETE /brands/:id` | code, name, logoKey, status |
| Suppliers | `GET/POST /suppliers`, `GET/PATCH /suppliers/:id`, `DELETE /suppliers/:id` | code, companyName, contactPerson, phone, email, address, taxId, creditTermDays, remark, status |
| Units | `GET/POST /units`, `GET/PATCH /units/:id`, `DELETE /units/:id` | code, name, baseFactor, status |
| Warehouses | `GET/POST /warehouses`, `GET/PATCH /warehouses/:id`, `DELETE /warehouses/:id` | code, name, address, contactPerson, phone, status |
| Locations | `GET/POST /warehouses/:warehouseId/locations`, `GET/PATCH /locations/:id`, `DELETE /locations/:id` | warehouseId, code, zone, rack, shelf, bin, status (`ACTIVE|INACTIVE`) |

Warehouse location representation follows the current backend model: one location record has a unique `code` within its warehouse and optional `zone`, `rack`, `shelf`, and `bin` strings. These fields express the physical hierarchy (for example, Zone A / Rack 01 / Shelf 02 / Bin 03); the API does not accept `parentId`, `level`, or `name`. `warehouseId` is supplied by the route on create and returned in the resource. Example create request: `{ "code": "A-01-02-03", "zone": "A", "rack": "01", "shelf": "02", "bin": "03", "status": "ACTIVE" }`. Successful responses use `{ "data": { "id": "21", "warehouseId": "3", "code": "A-01-02-03", "zone": "A", "rack": "01", "shelf": "02", "bin": "03", "status": "ACTIVE" } }`.

Product example create request:

~~~json
{
  "sku": "NB-001", "barcode": "8850000000012", "name": "Notebook", "description": "14 inch",
  "categoryId": "11", "brandId": "5", "supplierIds": ["8"], "unitId": "1",
  "costPrice": "25000.000000", "sellingPrice": "27900.000000",
  "minimumStock": "2.000000", "maximumStock": "20.000000", "reorderPoint": "5.000000",
  "trackingType": "SERIAL", "status": "ACTIVE"
}
~~~

201 response: `{ "data": { "id": "481", "sku": "NB-001", "barcode": "8850000000012", "name": "Notebook", "trackingType": "SERIAL", "status": "ACTIVE", "version": 1, "createdAt": "...", "updatedAt": "..." } }`.

Duplicate SKU/barcode returns 409 `SKU_EXISTS` / `BARCODE_EXISTS`. `DELETE /products/:id` is a soft archive operation only when policy allows; if stock or history exists, return 409 `PRODUCT_HAS_HISTORY` and require status `INACTIVE`. Images: `POST /products/:id/images` accepts one JPEG, PNG, or WebP multipart image up to 4 MiB; up to 10 images per product. The backend fully decodes and re-encodes the image, applies EXIF orientation, and rejects malformed, animated, mismatched, or oversized content (maximum 8192 px per dimension and 40 megapixels). `GET /products/:id/images/:imageId/download` and `DELETE /products/:id/images/:imageId` require authentication and product permissions. Storage keys are private and never client paths. Product import/export commands must validate every row, return row-indexed errors, and be permission audited.

## Inventory reads and reports

- `GET /inventory/balances?warehouseId=&productId=&categoryId=&locationId=&lowStock=&page=&pageSize=` → paginated balances with onHand, reserved, available, averageUnitCost and inventoryValue as decimal strings; permission `inventory.read`.
- `GET /inventory/movements?warehouseId=&productId=&movementType=&from=&to=&lotId=&serialId=` → immutable ledger list; permission `inventory.read` or `audit.read`.
- `GET /inventory/low-stock?warehouseId=` and `GET /inventory/reconciliation?warehouseId=&productId=` → read-only query results. Reconciliation returns ledgerQuantity, balanceQuantity, delta and checkedAt; it never edits balances. Mismatch is reported, then corrected through approved adjustment.
- `GET /dashboard/summary?from=&to=&warehouseId=&categoryId=` and `GET /dashboard/series?groupBy=day|month&from=&to=&warehouseId=&categoryId=` provide real DB aggregates, Bangkok-day boundaries, stock-in/out, valuation, low/out-of-stock counts, warehouse and movement summaries.
- Reports: `GET /reports/stock-balance`, `/reports/stock-movement`, `/reports/stock-in`, `/reports/stock-out`, `/reports/stock-transfer`, `/reports/stock-adjustment`, `/reports/low-stock`, `/reports/out-of-stock`, `/reports/inventory-valuation`, `/reports/inventory-aging`, `/reports/expired-products`, `/reports/serials`, `/reports/suppliers`. Shared filters: from/to, warehouseId, categoryId, productId, supplierId, page/pageSize; export formats use `?format=csv|xlsx|pdf` and require `reports.export`.

For “today”, calculate Asia/Bangkok local midnight boundaries and convert boundaries to UTC before querying. Inventory valuation uses Moving Weighted Average Cost with recorded ledger valuation; historical report queries use the value captured by movements, not current product costPrice.

## Stock documents and lifecycle

### Shared document representation

~~~json
{
  "id": "701", "documentNo": "SI-2026-000012", "documentType": "STOCK_IN",
  "status": "DRAFT", "warehouseId": "3", "transactionAt": "2026-12-14T03:00:00.000Z",
  "referenceNo": "INV-991", "remark": "Initial receipt", "version": 1,
  "createdBy": { "id": "17", "displayName": "Staff" }, "approvedBy": null,
  "items": [{ "id": "901", "lineNo": 1, "productId": "481", "locationId": "6", "quantity": "4.000000", "unitCost": "25000.000000", "lot": null, "serials": [] }],
  "createdAt": "...", "updatedAt": "..."
}
~~~

Common state values are `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CANCELLED`; only approved documents affect on-hand stock. Rejected drafts may be edited and resubmitted under a new version; cancelled/approved documents are immutable. Approved corrections use reversal, never edit.

Common request rules: warehouseId and item product/location must be in actor scope. Each line quantity is positive. LOT products require lot identity and optional manufacture/expiry date on inbound; SERIAL products require exactly one unique serial per unit. NORMAL products may not specify lot/serial. Supplier is required for `SUPPLIER_RECEIPT`, optional for other stock-in reasons. Server derives actor fields.

### Stock In

- `GET /stock-in` list; `POST /stock-in` create draft; `GET /stock-in/:id`; `PATCH /stock-in/:id` edit DRAFT/REJECTED with version.
- `POST /stock-in/:id/submit`, `POST /stock-in/:id/approve`, `POST /stock-in/:id/reject`, `POST /stock-in/:id/cancel` each require Idempotency-Key. Permissions: `stock-in.create`, `stock-in.submit`, `stock-in.approve`, `stock-in.reject`, `stock-in.cancel`; approval additionally requires warehouse scope. Approval posts positive `STOCK_IN`, `RETURN_IN` or `OPENING` movements as appropriate and updates quantity and weighted-average valuation atomically.
- Create example: `{ "warehouseId": "3", "supplierId": "8", "reason": "SUPPLIER_RECEIPT", "referenceNo": "INV-991", "transactionAt": "2026-12-14T03:00:00.000Z", "remark": "", "items": [{ "productId": "481", "locationId": "6", "quantity": "4.000000", "unitCost": "25000.000000", "lot": { "lotNumber": "LOT-A", "manufacturedOn": "2026-11-01", "expiresOn": "2027-11-01" }, "serialNumbers": [] }] }`.
- Approve body: `{ "version": 2 }`; reject body: `{ "version": 2, "reason": "Missing supplier document" }`; cancel body: `{ "version": 2, "reason": "Duplicate draft" }`.

### Stock Out

- `GET /stock-out`, `POST /stock-out`, `GET /stock-out/:id`, `PATCH /stock-out/:id`; commands are `POST /stock-out/:id/submit`, `POST /stock-out/:id/approve`, `POST /stock-out/:id/reject`, `POST /stock-out/:id/cancel`, each requiring Idempotency-Key and the matching `stock-out.submit|approve|reject|cancel` permission.
- Create: `{ "warehouseId": "3", "reason": "INTERNAL_USE", "recipient": "IT Team", "referenceNo": null, "remark": "", "items": [{ "productId": "481", "quantity": "1.000000", "locationId": "6", "lotId": null, "serialIds": ["9901"] }] }`.
- Reason enum: `SALE`, `INTERNAL_USE`, `RETURN_TO_SUPPLIER`, `DAMAGED`, `LOST`, `SAMPLE`. Approval rechecks available quantity while locks are held; shortage returns 422 `INSUFFICIENT_STOCK` and creates no partial movement. NORMAL allocations use FIFO; expiring LOT uses FEFO then FIFO tie-break; SERIAL must specify available serials at the selected warehouse. Movement type is `STOCK_OUT` or `RETURN_OUT` based on reason.

### Stock Transfers

- `GET /stock-transfers`, `POST /stock-transfers`, `GET /stock-transfers/:id`, `PATCH /stock-transfers/:id` for drafts.
- Commands: `POST /stock-transfers/:id/submit`, `POST /stock-transfers/:id/approve`, `POST /stock-transfers/:id/reject`, `POST /stock-transfers/:id/dispatch`, `POST /stock-transfers/:id/receive`, `POST /stock-transfers/:id/cancel`. Require idempotency key and the corresponding `transfers.submit|approve|reject|dispatch|receive|cancel` permission. Working states: `DRAFT → PENDING_APPROVAL → APPROVED → IN_TRANSIT → RECEIVED`; rejection returns to editable `REJECTED`; pre-dispatch may be cancelled. Cannot transfer to same warehouse.
- Create: `{ "sourceWarehouseId": "3", "destinationWarehouseId": "4", "transactionAt": "2026-12-14T03:00:00.000Z", "remark": "", "items": [{ "productId": "481", "sourceLocationId": "6", "quantity": "2.000000", "lotId": null, "serialIds": [] }] }`.
- Approval authorizes dispatch readiness but does not move quantity. Dispatch locks/rechecks source, posts `TRANSFER_OUT` and moves quantity/value to in-transit. Receive body `{ "version": 3, "items": [{ "itemId": "1101", "receivedQuantity": "2.000000", "destinationLocationId": "9" }] }`; requires destination warehouse grant, posts `TRANSFER_IN` exactly once and preserves carrying cost. Partial receipt policy is pending owner approval; working default requires full receipt or a separately documented discrepancy flow.

### Stock Counts and Adjustments

- `GET /stock-counts`, `POST /stock-counts`, `GET /stock-counts/:id`, `PATCH /stock-counts/:id`; commands are `POST /stock-counts/:id/submit`, `POST /stock-counts/:id/approve`, `POST /stock-counts/:id/reject`, `POST /stock-counts/:id/cancel`, each requiring Idempotency-Key and the matching `counts.submit|approve|reject|cancel` permission.
- Create snapshot: `{ "warehouseId": "3", "snapshotAt": "2026-12-14T03:00:00.000Z", "filters": { "categoryId": "11", "locationIds": ["6"] }, "lines": [{ "productId": "481", "locationId": "6", "lotId": null, "serialId": null, "countedQuantity": "3.000000", "reason": "Cycle count" }] }`.
- Each line stores systemQuantity and movementWatermark from server at snapshot; client cannot set these. Difference = counted - system. Approval checks no matching dimension movement newer than watermark. If stale, 409 `COUNT_STALE` with affected line IDs and no postings. Working policy is reject/recount instead of merging movement deltas. Approval requires reason for nonzero variance and posts `ADJUSTMENT_IN` or `ADJUSTMENT_OUT`, updates balances and ledger atomically. No direct balance editing endpoint exists.
- `POST /inventory/reversals` creates a reversal for an eligible approved source document: `{ "documentId": "701", "reason": "Incorrect receipt quantity" }`; requires `inventory.reverse`, warehouse authorization and Idempotency-Key. Response references original and reversal movements. It does not delete or change original ledger rows.

## Lot, serial and barcode contracts

- Product tracking type is fixed once stock/history exists; incompatible change returns 409 `TRACKING_TYPE_LOCKED`.
- Lot fields: lotNumber, manufacturedOn, expiresOn. Lot uniqueness is product + lotNumber (confirm whether supplier is also part of identity). FEFO order is expiresOn ascending, then receipt movement time, then ID; expired stock cannot be auto-allocated unless an explicit permission/policy allows it.
- `GET /products/:id/serials?warehouseId=&status=` returns authorized serial identity/state/location/history. Serial number is unique within product. Valid statuses: `IN_STOCK`, `RESERVED`, `IN_TRANSIT`, `ISSUED`, `DAMAGED`, `LOST`, `RETURNED`; only eligible states can be issued/transferred.
- `GET /products/barcode/:barcode` returns `{ "data": { "product": ..., "balances": [...] } }` within warehouse grants; 404 `BARCODE_NOT_FOUND` if absent. Duplicate SERIAL scan in one command returns 409 `SERIAL_DUPLICATE`; repeated NORMAL scan increments client line quantity, but final quantity is still validated server-side.

## Notifications, files, imports and exports

- `GET /notifications?read=&severity=&page=`; `POST /notifications/:id/read`; `POST /notifications/read-all`. User may read/update only own notifications.
- `POST /files` accepts validated multipart files; returns private file metadata/storage key. `GET /files/:id/download` checks object permission and streams file. Exact storage provider, limits, retention and malware scan are coordination decisions; never accept arbitrary public URLs.
- `POST /products/imports` starts a validated import; `GET /products/imports/:id` reports `QUEUED|PROCESSING|COMPLETED|FAILED` and row-level errors. Exports use report format query; large exports may be jobs with expiring, authorized download links.
- Notifications are emitted through a transactional outbox after a successful commit. Redis may fan out/cache/rate-limit, but is not the durable record.

## Permissions summary

| Role | Default capability |
|---|---|
| SUPER_ADMIN | All actions and all warehouses |
| ADMIN | Master data and user management allowed by assigned permissions/scope |
| WAREHOUSE_MANAGER | Warehouse operations/approval and reports for assigned warehouses |
| STOCK_STAFF | Create/submit receipts, issues, transfers and counts in assigned warehouses; no approval unless separately granted |
| AUDITOR | Read-only ledger, audit and reports in assigned warehouses |
| VIEWER | Read-only resources explicitly granted |

Permission examples are granular: `products.read/manage`, `warehouses.read/manage`, `inventory.read/reconcile/reverse`, `stock-in.create/submit/approve/reject/cancel`, `stock-out.create/submit/approve/reject/cancel`, `transfers.create/submit/approve/dispatch/receive`, `counts.create/submit/approve/reject/cancel`, `reports.read/export`, `users.manage`, `roles.manage`, `audit.read`. Backend checks permission plus every warehouse referenced by the operation. UI guards only hide/redirect.

## Compatibility and coordination decisions

These working defaults are explicit so frontend/backend can build against one contract. Confirm with product owner and database/backend before irreversible data or workflow decisions:

1. Public BIGINT IDs are decimal strings. Change to UUID only before API consumers/migrations depend on the choice.
2. Decimal scales and rounding remain subject to owner approval; do not convert monetary strings to JS Number for arithmetic.
3. Transfer working lifecycle includes approval before dispatch and full receipt. Partial receipt/discrepancy workflow needs owner decision.
4. Stock-out defaults FIFO; expiring lots use FEFO then FIFO. Expired-lot override permission needs an explicit policy.
5. Counts are non-blocking with movement watermark; stale counts must be recounted or rejected, never applied on stale stock silently.
6. Rejected documents may be edited and resubmitted; approved/cancelled documents are immutable and corrected with reversal.
7. LOT identity is product + lot number unless owner requires supplier-scoped lot uniqueness.
8. Access lifetime, refresh idle/absolute TTL, device limits, upload provider/limits, export async threshold, and numbering formats require sign-off before production.
9. “Today” means Asia/Bangkok calendar day converted to UTC bounds; dashboard low-stock and valuation definitions need product-owner sign-off.

