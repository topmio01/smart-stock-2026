import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  const columns = await queryInterface.describeTable('orders');
  if (!columns.payment_status) await queryInterface.addColumn('orders', 'payment_status', { type: DataTypes.ENUM('PENDING', 'VERIFYING', 'PAID', 'REJECTED'), allowNull: false, defaultValue: 'PENDING' });
  if (!columns.payment_amount) await queryInterface.addColumn('orders', 'payment_amount', { type: DataTypes.DECIMAL(19, 4), allowNull: true });
  if (!columns.payment_transferred_at) await queryInterface.addColumn('orders', 'payment_transferred_at', { type: DataTypes.DATE, allowNull: true });
  if (!columns.payment_slip_data) await queryInterface.addColumn('orders', 'payment_slip_data', { type: DataTypes.TEXT('long'), allowNull: true });
}
