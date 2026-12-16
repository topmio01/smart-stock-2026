import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

const id = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false };
const money = { type: DataTypes.DECIMAL(19, 4), allowNull: false };
const stamp = { created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }, updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } };

export async function up(queryInterface: QueryInterface) {
  await queryInterface.createTable('orders', {
    id, order_no: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    status: { type: DataTypes.ENUM('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERED', 'CANCELLED'), allowNull: false, defaultValue: 'PENDING' },
    customer_name: { type: DataTypes.STRING(160), allowNull: false }, customer_phone: { type: DataTypes.STRING(40), allowNull: false },
    shipping_address: { type: DataTypes.TEXT, allowNull: false }, province_code: { type: DataTypes.STRING(2), allowNull: false }, district_code: { type: DataTypes.STRING(4), allowNull: false }, subdistrict_code: { type: DataTypes.STRING(6), allowNull: false }, postal_code: { type: DataTypes.STRING(5), allowNull: false },
    subtotal: money, shipping_fee: money, total: money, tracking_no: { type: DataTypes.STRING(100), allowNull: true }, remark: { type: DataTypes.STRING(500), allowNull: true }, cancelled_reason: { type: DataTypes.STRING(500), allowNull: true }, ...stamp,
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  await queryInterface.createTable('order_items', {
    id, order_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'orders', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' }, product_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, references: { model: 'products', key: 'id' }, onUpdate: 'RESTRICT', onDelete: 'SET NULL' }, sku: { type: DataTypes.STRING(64), allowNull: false }, product_name: { type: DataTypes.STRING(200), allowNull: false }, quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, unit_price: money, line_total: money, ...stamp,
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  await queryInterface.addIndex('orders', ['status', 'created_at'], { name: 'idx_orders_status_created' });
  await queryInterface.addIndex('order_items', ['order_id'], { name: 'idx_order_items_order' });
  await queryInterface.sequelize.query("INSERT IGNORE INTO permissions (code, module, action, description, created_at, updated_at) VALUES ('orders.read', 'orders', 'read', 'Read customer orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), ('orders.manage', 'orders', 'manage', 'Update customer order status', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
  await queryInterface.sequelize.query("INSERT IGNORE INTO role_permissions (role_id, permission_id, granted_at) SELECT r.id, p.id, CURRENT_TIMESTAMP FROM roles r JOIN permissions p ON p.code IN ('orders.read', 'orders.manage') WHERE r.code IN ('ADMIN', 'SUPER_ADMIN')");
}
