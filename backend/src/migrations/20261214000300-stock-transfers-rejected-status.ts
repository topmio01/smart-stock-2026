import { DataTypes, QueryTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

const tableName = 'stock_transfers';
const columnName = 'status';
const baseValues = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'] as const;
const migratedValues = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'] as const;

function enumValues(columnType: string): string[] {
  const match = /^enum\((.*)\)$/i.exec(columnType);
  const definition = match?.[1];
  if (definition === undefined) throw new Error(`Expected ${tableName}.${columnName} to be a MySQL ENUM`);
  return [...definition.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((entry) => (entry[1] ?? '').replaceAll("\\'", "'").replaceAll('\\\\', '\\'));
}

function sameValues(actual: string[], expected: readonly string[]) {
  return actual.length === expected.length && expected.every((value) => actual.includes(value));
}

/** Add REJECTED while preserving the known initial-schema values. */
export async function up(queryInterface: QueryInterface) {
  const columns = await queryInterface.sequelize.query<{ COLUMN_TYPE: string }>(
    `SELECT COLUMN_TYPE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    { replacements: [tableName, columnName], type: QueryTypes.SELECT },
  );
  const column = columns[0];
  if (!column || columns.length !== 1) throw new Error(`Expected ${tableName}.${columnName} to exist before this migration`);

  const currentValues = enumValues(column.COLUMN_TYPE);
  if (sameValues(currentValues, migratedValues)) return;
  if (!sameValues(currentValues, baseValues)) {
    throw new Error(`Refusing to alter unexpected ${tableName}.${columnName} enum values`);
  }

  await queryInterface.changeColumn(tableName, columnName, {
    type: DataTypes.ENUM(...migratedValues),
    allowNull: false,
    defaultValue: 'DRAFT',
  });
}
