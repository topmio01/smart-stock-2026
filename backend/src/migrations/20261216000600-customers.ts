import { DataTypes } from 'sequelize';
import type { ModelAttributes, QueryInterface } from 'sequelize';

const id = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false };
const stamp = {
  created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
};
const customerFk = { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' };
const tableOptions = { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' };

// Retry-safe: every step checks for existing objects so a partial run can be re-applied.
async function createTableIfMissing(queryInterface: QueryInterface, table: string, attributes: ModelAttributes) {
  const tables = (await queryInterface.showAllTables()).map((entry) => String(typeof entry === 'string' ? entry : (entry as { tableName?: string }).tableName).toLowerCase());
  if (!tables.includes(table)) await queryInterface.createTable(table, attributes, tableOptions);
}

async function ensureIndex(queryInterface: QueryInterface, table: string, name: string, fields: string[]) {
  const indexes = await queryInterface.showIndex(table) as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === name)) await queryInterface.addIndex(table, fields, { name });
}

export async function up(queryInterface: QueryInterface) {
  await createTableIfMissing(queryInterface, 'customers', {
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
  });

  await createTableIfMissing(queryInterface, 'customer_addresses', {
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
  });
  await ensureIndex(queryInterface, 'customer_addresses', 'idx_customer_addresses_default', ['customer_id', 'is_default']);

  await createTableIfMissing(queryInterface, 'customer_sessions', {
    id, customer_id: customerFk,
    token_hash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    expires_at: { type: DataTypes.DATE, allowNull: false }, revoked_at: { type: DataTypes.DATE, allowNull: true },
    user_agent: { type: DataTypes.STRING(512), allowNull: true }, ip_hash: { type: DataTypes.CHAR(64), allowNull: true }, ...stamp,
  });
  await ensureIndex(queryInterface, 'customer_sessions', 'idx_customer_sessions_expiry', ['customer_id', 'expires_at']);

  await createTableIfMissing(queryInterface, 'customer_login_attempts', {
    id,
    customer_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
    phone_blind_index: { type: DataTypes.CHAR(64), allowNull: false }, ip_hash: { type: DataTypes.CHAR(64), allowNull: true },
    outcome: { type: DataTypes.ENUM('SUCCESS', 'INVALID', 'LOCKED', 'RATE_LIMITED'), allowNull: false },
    created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  });
  await ensureIndex(queryInterface, 'customer_login_attempts', 'idx_customer_login_attempts_phone_date', ['phone_blind_index', 'created_at']);

  const orderColumns = await queryInterface.describeTable('orders');
  if (!orderColumns.customer_id) {
    await queryInterface.addColumn('orders', 'customer_id', {
      type: DataTypes.BIGINT.UNSIGNED, allowNull: true,
      references: { model: 'customers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL',
    });
  }
  // Checked separately so a retry still creates the index if the column already exists.
  await ensureIndex(queryInterface, 'orders', 'idx_orders_customer_created', ['customer_id', 'created_at']);
}
