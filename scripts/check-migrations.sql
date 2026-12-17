-- Local check: which migrations ran, and whether the newest columns exist.
SELECT name FROM smart_stock.schema_migrations ORDER BY name;
SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'smart_stock'
  AND ((TABLE_NAME = 'product_images' AND COLUMN_NAME = 'color')
    OR (TABLE_NAME = 'order_reservations' AND COLUMN_NAME = 'consumed_at')
    OR (TABLE_NAME = 'orders' AND COLUMN_NAME IN ('payment_reviewed_at', 'shipped_at')));
