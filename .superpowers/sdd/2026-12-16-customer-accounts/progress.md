# SDD ledger — plan: docs/superpowers/plans/2026-12-16-customer-accounts.md

Pre-flight: Task 1 produces customer schema and crypto interfaces consumed by Tasks 2, 4, 5, and 6. The existing orders schema and session middleware must remain backward compatible for legacy admin/order records.

Ruling: Work on the existing `dev` branch because it is not `main` or `master`; preserve the user's current dirty worktree and do not reset or clean it.

Task 1: complete (implementation verified by migration `20261216000600-customers`, Backend typecheck, and `customer-crypto.test.ts` 4/4).
Task 2: implementation complete for register/login/logout/session lookup: Argon2id PIN hashing with pepper, encrypted phone/display name, blind-index lookup, lockout counters, hashed IP audit attempts, HttpOnly session cookie, and generic login errors. Verified with `customer-auth.test.ts` 4/4, Backend typecheck, and Local register/login smoke tests.
Task 3: implementation started: customer login/register views, Pinia store, mobile-first styling, route guards, and customer CSRF headers. Frontend build passed.
Task 4: implementation started: checkout and payment endpoints now require a customer session and CSRF token; orders store `customer_id`; payment ownership is checked. Full order integration test remains.
Task 5: implementation complete for customer account summary, own order list, and own order detail endpoints plus `/customer/account` frontend view. Backend typecheck and frontend build passed.

Ruling: Existing legacy orders remain nullable on `customer_id` so historical data is preserved; new customer checkout is authenticated and cannot create guest orders. Cost if wrong: legacy orders need a later controlled ownership backfill.
Ruling: Customer session cookie path is `/api/v1` rather than only `/api/v1/customer` so the same authenticated customer can submit orders and payment; cost if wrong: checkout would appear logged in but API would not receive the cookie.

