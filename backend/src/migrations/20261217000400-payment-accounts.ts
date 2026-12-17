import { DataTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

// Bank accounts customers transfer to. Managed in the admin; active ones are shown
// on the order confirmation and payment screens. Retry-safe.
export async function up(queryInterface: QueryInterface) {
  const tables = (await queryInterface.showAllTables()).map((entry) => String(typeof entry === 'string' ? entry : (entry as { tableName?: string }).tableName).toLowerCase());
  if (!tables.includes('payment_accounts')) {
    await queryInterface.createTable('payment_accounts', {
      id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false },
      account_type: { type: DataTypes.ENUM('BANK', 'PROMPTPAY'), allowNull: false, defaultValue: 'BANK' },
      bank_code: { type: DataTypes.STRING(20), allowNull: true },
      bank_name: { type: DataTypes.STRING(120), allowNull: false },
      account_name: { type: DataTypes.STRING(160), allowNull: false },
      account_number: { type: DataTypes.STRING(40), allowNull: false },
      branch: { type: DataTypes.STRING(120), allowNull: true },
      note: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      sort_order: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      updated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  }
  const indexes = await queryInterface.showIndex('payment_accounts') as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === 'uq_payment_accounts_number')) await queryInterface.addIndex('payment_accounts', ['account_type', 'account_number'], { name: 'uq_payment_accounts_number', unique: true });
  if (!indexes.some((index) => index.name === 'idx_payment_accounts_active')) await queryInterface.addIndex('payment_accounts', ['is_active', 'sort_order'], { name: 'idx_payment_accounts_active' });

  // Keep the account that was hard-coded on the storefront so nothing disappears after migrating.
  await queryInterface.sequelize.query(
    `INSERT IGNORE INTO payment_accounts (account_type, bank_code, bank_name, account_name, account_number, is_active, is_default, sort_order, created_at, updated_at)
     SELECT 'BANK', 'TTB', 'ธนาคารทหารไทยธนชาต', 'จิรวรรณ สุทธิพิจ', '2337167882', TRUE, TRUE, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     WHERE NOT EXISTS (SELECT 1 FROM payment_accounts)`,
  );

  await queryInterface.sequelize.query("INSERT IGNORE INTO permissions (code, module, action, description, created_at, updated_at) VALUES ('payment-accounts.read', 'payment-accounts', 'read', 'Read payment accounts', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), ('payment-accounts.manage', 'payment-accounts', 'manage', 'Manage payment accounts', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)");
  await queryInterface.sequelize.query("INSERT IGNORE INTO role_permissions (role_id, permission_id, granted_at) SELECT r.id, p.id, CURRENT_TIMESTAMP FROM roles r JOIN permissions p ON p.code IN ('payment-accounts.read', 'payment-accounts.manage') WHERE r.code IN ('ADMIN', 'SUPER_ADMIN')");
}
