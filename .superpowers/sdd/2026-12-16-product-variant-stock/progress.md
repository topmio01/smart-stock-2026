# SDD ledger — plan: docs/superpowers/plans/2026-12-16-product-variant-stock.md

Pre-flight: Task 1 produces the ProductVariant schema and associations consumed by Tasks 2–6; stock balance and document foreign keys are shared by Tasks 2–4 and must remain backward-compatible with existing product-only records.

Ruling: The repository is already on the `dev` branch and contains unrelated user changes, so implementation will preserve those changes and add only the planned variant work.

Ruling: The provided SDD shell scripts cannot run in this Windows workspace because Bash receives an access-denied launch error; task briefs and progress will be tracked manually in this ledger.

Task 1: complete — Added `product_variants`, nullable variant foreign keys, variant-aware inventory dimension, default variants for existing products, and verified local migration `20261216000400-product-variants` applied successfully. Existing append-only stock movement rows intentionally retain immutable product-only references.

Task 2: complete — Added nested Variant list/create/bulk-create/update API, duplicate SKU/option validation, Product create default/matrix Variant generation, and Product responses with per-variant on-hand.

Task 3: complete — Stock document lines, balances, movements, and server-side order stock lookup now use `variantId`; omitted IDs resolve only for Default Variant products, and existing append-only movements remain immutable.

Task 4: complete — Store API exposes variant prices/available stock, checkout validates and prices the selected Variant server-side, and cart/order detail retain `variantId`.

Task 5: complete — Product form generates Variant matrix payloads from inline color/size options and supports editing existing Variant prices/options through the product update flow. Full per-row bulk stock editor remains deferred because stock changes must create movements.

Task 6: complete — Stock document UI adds Variant selection for multi-variant products and removes the unused supplier display from the Stock In screen. A separate stock overview dashboard remains deferred.

Task 7: complete — Added handoff documentation, ran local migration, Product Variant unit tests, backend typecheck, frontend production build, and `git diff --check`.
