import { DataTypes, QueryTypes, Sequelize } from 'sequelize';
import type { QueryInterface } from 'sequelize';

const tableName = 'stock_document_item_serial_inputs';
const constraintName = 'fk_doc_item_serial_input_item';
const indexName = 'uq_doc_item_serial_input_item_number';

async function ensureForeignKey(queryInterface: QueryInterface) {
  const constraints = await queryInterface.sequelize.query<{
    CONSTRAINT_NAME: string;
    DELETE_RULE: string;
    UPDATE_RULE: string;
    REFERENCED_TABLE_NAME: string;
    REFERENCED_COLUMN_NAME: string;
  }>(
    `SELECT rc.CONSTRAINT_NAME, rc.DELETE_RULE, rc.UPDATE_RULE, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME
     FROM information_schema.REFERENTIAL_CONSTRAINTS rc
     JOIN information_schema.KEY_COLUMN_USAGE kcu
       ON kcu.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA
       AND kcu.TABLE_NAME = rc.TABLE_NAME
       AND kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
     WHERE rc.CONSTRAINT_SCHEMA = DATABASE()
       AND rc.TABLE_NAME = ?
       AND kcu.COLUMN_NAME = 'stock_document_item_id'`,
    { replacements: [tableName], type: QueryTypes.SELECT },
  );

  if (constraints.length > 1) {
    throw new Error(`Expected at most one ${tableName} foreign key for stock_document_item_id`);
  }

  const existing = constraints[0];
  const updateRestricted = existing && ['RESTRICT', 'NO ACTION'].includes(existing.UPDATE_RULE.toUpperCase());
  if (existing?.REFERENCED_TABLE_NAME === 'stock_document_items'
    && existing.REFERENCED_COLUMN_NAME === 'id'
    && existing.DELETE_RULE.toUpperCase() === 'CASCADE'
    && updateRestricted) return;

  if (existing) {
    const safeConstraintName = existing.CONSTRAINT_NAME.replaceAll('`', '``');
    await queryInterface.sequelize.query(`ALTER TABLE \`${tableName}\` DROP FOREIGN KEY \`${safeConstraintName}\``);
  }

  await queryInterface.sequelize.query(
    `ALTER TABLE \`${tableName}\`
     ADD CONSTRAINT \`${constraintName}\` FOREIGN KEY (stock_document_item_id)
     REFERENCES stock_document_items (id) ON UPDATE RESTRICT ON DELETE CASCADE`,
  );
}

async function ensureUniqueIndex(queryInterface: QueryInterface) {
  const indexes = await queryInterface.showIndex(tableName) as Array<{
    name?: string;
    unique?: boolean;
    fields?: Array<{ attribute?: string; name?: string }>;
  }>;
  const existing = indexes.find((index) => index.name === indexName);
  if (!existing) {
    await queryInterface.addIndex(tableName, ['stock_document_item_id', 'serial_number'], { name: indexName, unique: true });
    return;
  }

  const fields = existing.fields?.map((field) => field.attribute ?? field.name);
  if (existing.unique !== true || fields?.join(',') !== 'stock_document_item_id,serial_number') {
    throw new Error(`Existing index ${indexName} does not match the required unique draft-serial key`);
  }
}

/**
 * Stores serial numbers entered on draft stock-document lines. It intentionally
 * does not create or reserve inventory_serials; that happens only when the
 * stock-in document is approved/posted.
 */
export async function up(queryInterface: QueryInterface) {
  const tables = await queryInterface.showAllTables();
  const existingTables = new Set(tables.map((table) => (typeof table === 'string' ? table : String((table as { tableName?: string }).tableName ?? table)).toLowerCase()));

  if (!existingTables.has(tableName)) {
    await queryInterface.createTable(tableName, {
      id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false },
      stock_document_item_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'stock_document_items', key: 'id' },
        onUpdate: 'RESTRICT',
        onDelete: 'CASCADE',
      },
      serial_number: { type: DataTypes.STRING(160), allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'), onUpdate: 'CURRENT_TIMESTAMP' },
    }, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
  }

  await ensureForeignKey(queryInterface);
  await ensureUniqueIndex(queryInterface);
}
