import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

// Customer wishlist ("สินค้าที่ชื่นชอบ"). One row per customer + product. Retry-safe.
export async function up(queryInterface: QueryInterface) {
  const tables = (await queryInterface.showAllTables()).map((entry) => String(typeof entry === 'string' ? entry : (entry as { tableName?: string }).tableName).toLowerCase());
  if (!tables.includes('customer_favorites')) {
    await queryInterface.createTable('customer_favorites', {
      id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false },
      customer_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      product_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'products', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  }
  const indexes = await queryInterface.showIndex('customer_favorites') as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === 'uq_customer_favorites')) await queryInterface.addIndex('customer_favorites', ['customer_id', 'product_id'], { name: 'uq_customer_favorites', unique: true });
  if (!indexes.some((index) => index.name === 'idx_customer_favorites_recent')) await queryInterface.addIndex('customer_favorites', ['customer_id', 'created_at'], { name: 'idx_customer_favorites_recent' });
}
