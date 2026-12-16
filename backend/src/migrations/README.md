# Database runner

Run these commands in the project backend container or another approved one-off runner on the project Compose network. The runner requires `NODE_ENV=development` and complete `DB_*` settings. MySQL TLS is mandatory: `DB_SSL_CA` must point to the mounted PEM CA certificate. The expected Compose mount path is `/run/smart-stock-certs/ca.pem`; confirm the mount exists before running. Set `DB_HOST=mysql` so TLS verifies the server certificate identity against the `mysql` service hostname. The connection fails closed if the CA file is missing or invalid. The runner never calls Sequelize `sync`, resets a database, or exposes a rollback command.

```powershell
docker compose exec -e NODE_ENV=development backend npm run db:migrate
docker compose exec -e NODE_ENV=development -e SMART_STOCK_SEED_DEMO=true backend npm run db:seed
```

Do not run these commands from the host unless that environment has the same trusted CA PEM mounted and supplies `DB_SSL_CA`; a missing CA is an intentional startup error. Never disable certificate verification or use public-key retrieval as a substitute for TLS.

## Migration privileges

The normal application account must not receive `SUPER`. For `migrate` only, the runner accepts an optional one-off migration account through `MIGRATION_DB_USER` and `MIGRATION_DB_PASSWORD`; these override `DB_USER`/`DB_PASSWORD` for that process only and are ignored by `seed` and application startup. Keep the account out of the runtime service environment. On a MySQL server with binary logging enabled and `log_bin_trust_function_creators=OFF`, MySQL requires elevated privilege to create triggers. Supply the necessary one-off migration access through a controlled local Compose execution, then remove it from that process. Do not switch the global trust setting as a shortcut. In production, have the DBA install and own these append-only triggers through the production change process, while the runtime account has no `TRIGGER` privilege and cannot update or delete ledger/audit rows.

The migration runner records applied migration names in `schema_migrations`. Running `migrate` again skips an applied migration. The development seeder uses insert-if-missing behavior and can be repeated. Demo users are inactive unless `SMART_STOCK_DEMO_PASSWORD` is supplied for that development run; a shared or default production password is never generated.

## Draft stock-in serial numbers

## Thai address master data

Migration `20261216000100-thai-address` creates the province, district, subdistrict, and postal-code tables used by the storefront checkout. After applying migrations, import the pinned GeoThai dataset with:

```powershell
docker compose exec backend npm run db:seed:address
```

The seed imports data from [GeoThai](https://github.com/GeoThai/data), which is provided under CC BY 4.0. Keep this attribution when redistributing the application or the imported address data.

Migration `20261214000200-stock-document-item-serial-inputs` adds `stock_document_item_serial_inputs`, a child table for serial numbers entered on draft stock-document lines. It is safe to retry after partial DDL and does not create or reserve `inventory_serials`; those identities are created only during document approval/posting. The relationship cascades only when its draft line is deleted, and duplicate serial text on the same line is rejected by a unique index. This migration is forward-only and has no rollback command.

Migration `20261214000300-stock-transfers-rejected-status` adds the `REJECTED` value to `stock_transfers.status`. It is forward-only and idempotent. It accepts only the known initial enum or the already-migrated enum, and fails closed if the database has any other status values so it cannot silently discard them. It does not update or remove transfer rows.

## Rollback policy

`down` removes this migration's tables and therefore is destructive. It is deliberately absent from the runner. The migration refuses rollback unless all of these checks pass:

- `NODE_ENV=development`
- `DB_NAME` matches `smart_stock_test_<unique suffix>`
- `SMART_STOCK_ALLOW_DESTRUCTIVE_ROLLBACK=true`
- the database contains no rows in these tables and no unrelated tables

To check `up` and `down`, first create a new, empty, project-local test schema on an isolated development MySQL instance, set `DB_NAME` to its unique `smart_stock_test_<suffix>` name, and run the migration's exported `up` twice. Then invoke the exported `down` directly from a temporary local test harness with the rollback opt-in set. Confirm that the schema is empty again, then close the connection. Do not seed that schema before checking `down`, and do not point this test at a shared, existing, or production database. The `migrate` runner itself stays forward-only.

The rollback flow is documented but was not executed as part of the initial implementation.

## Product Variant migration

`20261216000400-product-variants` เพิ่ม `product_variants`, ผูก `variant_id` กับตาราง Stock/Order และสร้าง Default Variant จาก SKU เดิมโดยไม่ลบข้อมูลเดิม การแก้ Stock หลัง migration ต้องผ่าน Stock Movement ตาม flow เดิม
