import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

// Marks reservations that were turned into a real stock-out when an order ships,
// and links the generated stock-out documents back to the order. Retry-safe.
export async function up(queryInterface: QueryInterface) {
  const reservationColumns = await queryInterface.describeTable('order_reservations');
  if (!reservationColumns.consumed_at) await queryInterface.addColumn('order_reservations', 'consumed_at', { type: DataTypes.DATE, allowNull: true });
  if (!reservationColumns.stock_document_id) await queryInterface.addColumn('order_reservations', 'stock_document_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, references: { model: 'stock_documents', key: 'id' }, onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  const orderColumns = await queryInterface.describeTable('orders');
  if (!orderColumns.shipped_at) await queryInterface.addColumn('orders', 'shipped_at', { type: DataTypes.DATE, allowNull: true });
}
