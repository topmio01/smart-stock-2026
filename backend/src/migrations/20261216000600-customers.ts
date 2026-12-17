import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

const id = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false };
const stamp = {
  created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
};
const customerFk = { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' };

export async function up(queryInterface: QueryInterface) {
  await queryInterface.createTable('customers', {
    id,
    phone_ciphertext: { type: DataTypes.TEXT, allowNull: false },
    phone_blind_index: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    pin_hash: { type: DataTypes.STRING(255), allowNull: false },
    display_name_ciphertext: { type: DataTypes.TEXT, allowNull: true },
    status: { type: DataTypes.ENUM('ACTIVE', 'LOCKED', 'DISABLED'), allowNull: false, defaultValue: 'ACTIVE' },
    force_pin_change: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    failed_login_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    locked_until: { type: DataTypes.DATE, allowNull: true },
    last_login_at: { type: DataTypes.DATE, allowNull: true },
    privacy_consent_at: { type: DataTypes.DATE, allowNull: false },
    ...stamp,
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });

  await queryInterface.createTable('customer_addresses', {
    id, customer_id: customerFk,
    label: { type: DataTypes.STRING(80), allowNull: false },
    recipient_ciphertext: { type: DataTypes.TEXT, allowNull: false },
    phone_ciphertext: { type: DataTypes.TEXT, allowNull: false },
    address_ciphertext: { type: DataTypes.TEXT, allowNull: false },
    province_code: { type: DataTypes.STRING(2), allowNull: false },
    district_code: { type: DataTypes.STRING(4), allowNull: false },
    subdistrict_code: { type: DataTypes.STRING(6), allowNull: false },
    postal_code: { type: DataTypes.STRING(5), allowNull: false },
    is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, ...stamp,
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  await queryInterface.addIndex('customer_addresses', ['customer_id', 'is_default'], { name: 'idx_customer_addresses_default' });

  await queryInterface.createTable('customer_sessions', {
    id, customer_id: customerFk,
    token_hash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    expires_at: { type: DataTypes.DATE, allowNull: false }, revoked_at: { type: DataTypes.DATE, allowNull: true },
    user_agent: { type: DataTypes.STRING(512), allowNull: true }, ip_hash: { type: DataTypes.CHAR(64), allowNull: true }, ...stamp,
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  await queryInterface.addIndex('customer_sessions', ['customer_id', 'expires_at'], { name: 'idx_customer_sessions_expiry' });

  await queryInterface.createTable('customer_login_attempts', {
    id,
    customer_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
    phone_blind_index: { type: DataTypes.CHAR(64), allowNull: false }, ip_hash: { type: DataTypes.CHAR(64), allowNull: true },
    outcome: { type: DataTypes.ENUM('SUCCESS', 'INVALID', 'LOCKED', 'RATE_LIMITED'), allowNull: false },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  await queryInterface.addIndex('customer_login_attempts', ['phone_blind_index', 'created_at'], { name: 'idx_customer_login_attempts_phone_date' });

  const orderColumns = await queryInterface.describeTable('orders');
  if (!orderColumns.customer_id) {
    await queryInterface.addColumn('orders', 'customer_id', {
      type: DataTypes.BIGINT.UNSIGNED, allowNull: true,
      references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('orders', ['customer_id', 'created_at'], { name: 'idx_orders_customer_created' });
  }
}
