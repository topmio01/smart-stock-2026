import { DataTypes, QueryTypes } from 'sequelize';
import type { ModelAttributeColumnOptions, QueryInterface } from 'sequelize';

const id = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false };

async function addColumnIfMissing(queryInterface: QueryInterface, table: string, column: string, definition: ModelAttributeColumnOptions) {
  const columns = await queryInterface.describeTable(table);
  if (!columns[column]) await queryInterface.addColumn(table, column, definition);
}

async function addForeignKeyIfMissing(queryInterface: QueryInterface, table: string, column: string, referencedTable: string, name: string) {
  const [rows] = await queryInterface.sequelize.query<{ CONSTRAINT_NAME: string }>(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? AND REFERENCED_TABLE_NAME = ?`,
    { replacements: [table, column, referencedTable], type: QueryTypes.SELECT },
  );
  if (!rows) {
    await queryInterface.addConstraint(table, { fields: [column], type: 'foreign key', name, references: { table: referencedTable, field: 'id' }, onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  }
}

async function ensureIndex(queryInterface: QueryInterface, table: string, name: string, fields: string[], unique = false) {
  const indexes = await queryInterface.showIndex(table) as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === name)) await queryInterface.addIndex(table, fields, { name, unique });
}

export async function up(queryInterface: QueryInterface) {
  const tables = new Set((await queryInterface.showAllTables()).map((table) => String(typeof table === 'string' ? table : (table as { tableName?: string }).tableName).toLowerCase()));

  if (!tables.has('product_variants')) {
    await queryInterface.createTable('product_variants', {
      id,
      product_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      sku: { type: DataTypes.STRING(64), allowNull: false },
      color: { type: DataTypes.STRING(80), allowNull: true },
      size: { type: DataTypes.STRING(80), allowNull: true },
      cost_price: { type: DataTypes.DECIMAL(19, 4), allowNull: true },
      selling_price: { type: DataTypes.DECIMAL(19, 4), allowNull: true },
      status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  }

  // Each follow-up step is checked separately so a run that stopped after
  // createTable can be retried without skipping the constraints below.
  await addForeignKeyIfMissing(queryInterface, 'product_variants', 'product_id', 'products', 'fk_product_variants_product');
  await ensureIndex(queryInterface, 'product_variants', 'uq_product_variants_sku', ['sku'], true);
  const variantColumns = await queryInterface.describeTable('product_variants');
  if (!variantColumns.color_key) await queryInterface.sequelize.query("ALTER TABLE product_variants ADD COLUMN `color_key` VARCHAR(80) GENERATED ALWAYS AS (COALESCE(`color`, '')) STORED");
  if (!variantColumns.size_key) await queryInterface.sequelize.query("ALTER TABLE product_variants ADD COLUMN `size_key` VARCHAR(80) GENERATED ALWAYS AS (COALESCE(`size`, '')) STORED");
  await ensureIndex(queryInterface, 'product_variants', 'uq_product_variants_option', ['product_id', 'color_key', 'size_key'], true);

  for (const table of ['inventory_balances', 'stock_document_items', 'stock_movements', 'order_items']) {
    if (tables.has(table)) {
      await addColumnIfMissing(queryInterface, table, 'variant_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
      await addForeignKeyIfMissing(queryInterface, table, 'variant_id', 'product_variants', `fk_${table}_variant`);
      await ensureIndex(queryInterface, table, `idx_${table}_variant`, ['variant_id']);
    }
  }

  // MySQL may have selected the old composite unique index as the supporting
  // index for the product FK. Create a dedicated product index before replacing
  // that dimension index with the variant-aware one.
  await ensureIndex(queryInterface, 'inventory_balances', 'idx_inventory_balance_product', ['product_id']);
  const balanceIndexes = await queryInterface.showIndex('inventory_balances') as Array<{ name?: string }>;
  if (balanceIndexes.some((index) => index.name === 'uq_inventory_dimension')) await queryInterface.removeIndex('inventory_balances', 'uq_inventory_dimension');
  const balanceColumns = await queryInterface.describeTable('inventory_balances');
  if (!balanceColumns.variant_key) await queryInterface.sequelize.query("ALTER TABLE inventory_balances ADD COLUMN `variant_key` BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(`variant_id`, 0)) STORED");
  await ensureIndex(queryInterface, 'inventory_balances', 'uq_inventory_dimension', ['product_id', 'warehouse_id', 'variant_key', 'location_key', 'lot_key', 'serial_key'], true);

  await queryInterface.sequelize.query(
    `INSERT INTO product_variants (product_id, sku, cost_price, selling_price, status, created_at, updated_at)
     SELECT p.id, p.sku, p.cost_price, p.selling_price, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     FROM products p LEFT JOIN product_variants v ON v.product_id = p.id
     WHERE v.id IS NULL`,
  );
  await queryInterface.sequelize.query('UPDATE inventory_balances b JOIN product_variants v ON v.product_id = b.product_id AND v.color IS NULL AND v.size IS NULL SET b.variant_id = v.id WHERE b.variant_id IS NULL');
  await queryInterface.sequelize.query('UPDATE stock_document_items i JOIN product_variants v ON v.product_id = i.product_id AND v.color IS NULL AND v.size IS NULL SET i.variant_id = v.id WHERE i.variant_id IS NULL');
  // Stock movements are intentionally append-only and protected by a database
  // trigger. Existing rows keep their product_id as the immutable historical
  // reference; new movements will always carry variant_id.
  if (tables.has('order_items')) await queryInterface.sequelize.query('UPDATE order_items i JOIN product_variants v ON v.product_id = i.product_id AND v.color IS NULL AND v.size IS NULL SET i.variant_id = v.id WHERE i.variant_id IS NULL');
}
