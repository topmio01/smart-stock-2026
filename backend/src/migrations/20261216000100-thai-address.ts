import { DataTypes, QueryInterface, Sequelize } from 'sequelize';
import type { ModelAttributes } from 'sequelize';

const timestamps = { created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }, updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') } };

// Retry-safe: every step checks for existing objects so a partial run can be re-applied.
async function createTableIfMissing(queryInterface: QueryInterface, table: string, attributes: ModelAttributes) {
  const tables = (await queryInterface.showAllTables()).map((entry) => String(typeof entry === 'string' ? entry : (entry as { tableName?: string }).tableName).toLowerCase());
  if (!tables.includes(table)) await queryInterface.createTable(table, attributes);
}

async function ensureIndex(queryInterface: QueryInterface, table: string, name: string, fields: string[]) {
  const indexes = await queryInterface.showIndex(table) as Array<{ name?: string }>;
  if (!indexes.some((index) => index.name === name)) await queryInterface.addIndex(table, fields, { name });
}

export async function up(queryInterface: QueryInterface): Promise<void> {
  await createTableIfMissing(queryInterface, 'thai_provinces', { code: { type: DataTypes.STRING(2), primaryKey: true, allowNull: false }, name_th: { type: DataTypes.STRING(120), allowNull: false }, name_en: { type: DataTypes.STRING(120), allowNull: false }, ...timestamps });
  await createTableIfMissing(queryInterface, 'thai_districts', { code: { type: DataTypes.STRING(4), primaryKey: true, allowNull: false }, province_code: { type: DataTypes.STRING(2), allowNull: false, references: { model: 'thai_provinces', key: 'code' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' }, name_th: { type: DataTypes.STRING(120), allowNull: false }, name_en: { type: DataTypes.STRING(120), allowNull: false }, ...timestamps });
  await createTableIfMissing(queryInterface, 'thai_subdistricts', { code: { type: DataTypes.STRING(6), primaryKey: true, allowNull: false }, district_code: { type: DataTypes.STRING(4), allowNull: false, references: { model: 'thai_districts', key: 'code' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' }, province_code: { type: DataTypes.STRING(2), allowNull: false, references: { model: 'thai_provinces', key: 'code' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' }, name_th: { type: DataTypes.STRING(120), allowNull: false }, name_en: { type: DataTypes.STRING(120), allowNull: false }, ...timestamps });
  await createTableIfMissing(queryInterface, 'thai_postal_codes', { subdistrict_code: { type: DataTypes.STRING(6), primaryKey: true, allowNull: false, references: { model: 'thai_subdistricts', key: 'code' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' }, postal_code: { type: DataTypes.STRING(5), primaryKey: true, allowNull: false }, ...timestamps });
  await ensureIndex(queryInterface, 'thai_districts', 'idx_thai_districts_province', ['province_code']);
  await ensureIndex(queryInterface, 'thai_subdistricts', 'idx_thai_subdistricts_district', ['district_code']);
}
