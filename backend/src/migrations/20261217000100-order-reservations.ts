import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

// Records which inventory balance rows each order line reserved, so a cancel
// releases exactly what was reserved. Retry-safe.
export async function up(queryInterface: QueryInterface) {
  const tables = (await queryInterface.showAllTables()).map((entry) => String(typeof entry === 'string' ? entry : (entry as { tableName?: string }).tableName).toLowerCase());
  if (!tables.includes('order_reservations')) {
    await queryInterface.createTable('order_reservations', {
      id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false },
      order_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      order_item_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'order_items', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      balance_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'inventory_balances', key: 'id' }, onUpdate: 'RESTRICT', onDelete: 'RESTRICT' },
      quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false },
      released_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  }
  const indexes = await queryInterface.showIndex('order_reservations') as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === 'idx_order_reservations_order')) await queryInterface.addIndex('order_reservations', ['order_id', 'released_at'], { name: 'idx_order_reservations_order' });

  const orderColumns = await queryInterface.describeTable('orders');
  if (!orderColumns.payment_reviewed_at) await queryInterface.addColumn('orders', 'payment_reviewed_at', { type: DataTypes.DATE, allowNull: true });
  if (!orderColumns.payment_reviewed_by) await queryInterface.addColumn('orders', 'payment_reviewed_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  if (!orderColumns.payment_reject_reason) await queryInterface.addColumn('orders', 'payment_reject_reason', { type: DataTypes.STRING(500), allowNull: true });
}
