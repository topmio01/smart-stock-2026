import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  const productColumns = await queryInterface.describeTable('products');
  if (!productColumns.options) await queryInterface.addColumn('products', 'options', { type: DataTypes.JSON, allowNull: true });
  const orderItemColumns = await queryInterface.describeTable('order_items');
  if (!orderItemColumns.color) await queryInterface.addColumn('order_items', 'color', { type: DataTypes.STRING(80), allowNull: true });
  if (!orderItemColumns.size) await queryInterface.addColumn('order_items', 'size', { type: DataTypes.STRING(80), allowNull: true });
}
