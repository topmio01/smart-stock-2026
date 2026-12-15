import { DataTypes, QueryTypes, Sequelize } from 'sequelize';
import type { ModelAttributeColumnOptions, QueryInterface } from 'sequelize';

const BIGINT = DataTypes.BIGINT.UNSIGNED;
const id = () => ({ type: BIGINT, primaryKey: true, autoIncrement: true, allowNull: false });
const fk = (table: string, allowNull = false) => ({
  type: BIGINT,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: allowNull ? 'SET NULL' : 'RESTRICT',
});
const restrictedFk = (table: string, allowNull = false) => ({ ...fk(table, allowNull), onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
const createdAt = () => ({ type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') });
const updatedAt = () => ({ type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'), onUpdate: 'CURRENT_TIMESTAMP' });
const timestamps = () => ({ created_at: createdAt(), updated_at: updatedAt() });
const qty = (allowNull = false) => ({ type: DataTypes.DECIMAL(20, 4), allowNull, defaultValue: allowNull ? null : '0.0000' });
const money = (allowNull = false) => ({ type: DataTypes.DECIMAL(19, 4), allowNull, defaultValue: allowNull ? null : '0.0000' });
const enumType = (...values: string[]) => DataTypes.ENUM(...values);

const tableDefinitions: Array<[string, Record<string, ModelAttributeColumnOptions>]> = [
  ['roles', {
    id: id(), code: { type: DataTypes.STRING(40), allowNull: false, unique: true }, name: { type: DataTypes.STRING(100), allowNull: false },
    description: { type: DataTypes.STRING(500), allowNull: true }, is_system: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, ...timestamps(),
  }],
  ['permissions', {
    id: id(), code: { type: DataTypes.STRING(100), allowNull: false, unique: true }, module: { type: DataTypes.STRING(64), allowNull: false },
    action: { type: DataTypes.STRING(32), allowNull: false }, description: { type: DataTypes.STRING(500), allowNull: true }, ...timestamps(),
  }],
  ['users', {
    id: id(), name: { type: DataTypes.STRING(160), allowNull: false }, email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
    password_hash: { type: DataTypes.STRING(255), allowNull: false }, status: { type: enumType('ACTIVE', 'INACTIVE', 'LOCKED'), allowNull: false, defaultValue: 'ACTIVE' },
    last_login_at: { type: DataTypes.DATE, allowNull: true }, password_changed_at: { type: DataTypes.DATE, allowNull: true }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['warehouses', {
    id: id(), code: { type: DataTypes.STRING(32), allowNull: false, unique: true }, name: { type: DataTypes.STRING(160), allowNull: false },
    address: { type: DataTypes.TEXT, allowNull: true }, contact_person: { type: DataTypes.STRING(160), allowNull: true }, phone: { type: DataTypes.STRING(40), allowNull: true },
    status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['units', {
    id: id(), code: { type: DataTypes.STRING(24), allowNull: false, unique: true }, name: { type: DataTypes.STRING(80), allowNull: false },
    base_factor: { type: DataTypes.DECIMAL(20, 8), allowNull: false, defaultValue: '1.00000000' }, abbreviation: { type: DataTypes.STRING(24), allowNull: false }, decimal_places: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 4 },
    status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['categories', {
    id: id(), code: { type: DataTypes.STRING(48), allowNull: false, unique: true }, name: { type: DataTypes.STRING(160), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true }, parent_id: fk('categories', true), status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
    ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['brands', {
    id: id(), code: { type: DataTypes.STRING(48), allowNull: false, unique: true }, name: { type: DataTypes.STRING(160), allowNull: false },
    logo_key: { type: DataTypes.STRING(1024), allowNull: true }, status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
    ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['suppliers', {
    id: id(), code: { type: DataTypes.STRING(48), allowNull: false, unique: true }, company_name: { type: DataTypes.STRING(200), allowNull: false },
    contact_person: { type: DataTypes.STRING(160), allowNull: true }, phone: { type: DataTypes.STRING(40), allowNull: true }, email: { type: DataTypes.STRING(254), allowNull: true },
    address: { type: DataTypes.TEXT, allowNull: true }, tax_id: { type: DataTypes.STRING(40), allowNull: true, unique: true },
    credit_term_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, remark: { type: DataTypes.TEXT, allowNull: true },
    status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['user_roles', {
    user_id: { ...fk('users'), primaryKey: true }, role_id: { ...fk('roles'), primaryKey: true }, assigned_by: fk('users', true), assigned_at: createdAt(),
  }],
  ['role_permissions', {
    role_id: { ...fk('roles'), primaryKey: true }, permission_id: { ...fk('permissions'), primaryKey: true }, granted_at: createdAt(),
  }],
  ['user_warehouses', {
    user_id: { ...fk('users'), primaryKey: true }, warehouse_id: { ...fk('warehouses'), primaryKey: true }, granted_by: fk('users', true), granted_at: createdAt(),
  }],
  ['refresh_tokens', {
    id: id(), user_id: fk('users'), token_hash: { type: DataTypes.CHAR(64), allowNull: false, unique: true }, family_id: { type: DataTypes.UUID, allowNull: false },
    expires_at: { type: DataTypes.DATE, allowNull: false }, revoked_at: { type: DataTypes.DATE, allowNull: true }, replaced_by_token_id: fk('refresh_tokens', true),
    user_agent: { type: DataTypes.STRING(512), allowNull: true }, ip_address: { type: DataTypes.BLOB('tiny'), allowNull: true }, ...timestamps(),
  }],
  ['login_history', {
    id: id(), user_id: fk('users'), outcome: { type: DataTypes.STRING(32), allowNull: false }, ip_hash: { type: DataTypes.CHAR(64), allowNull: true },
    created_at: createdAt(),
  }],
];

// Remaining tables are declared separately so FK order stays obvious and reviewable.
const remainingDefinitions: Array<[string, Record<string, ModelAttributeColumnOptions>]> = [
  ['warehouse_locations', {
    id: id(), warehouse_id: fk('warehouses'), code: { type: DataTypes.STRING(64), allowNull: false }, zone: { type: DataTypes.STRING(32), allowNull: true },
    rack: { type: DataTypes.STRING(32), allowNull: true }, shelf: { type: DataTypes.STRING(32), allowNull: true }, bin: { type: DataTypes.STRING(32), allowNull: true },
    status: { type: enumType('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['products', {
    id: id(), sku: { type: DataTypes.STRING(64), allowNull: false, unique: true }, barcode: { type: DataTypes.STRING(128), allowNull: true, unique: true },
    name: { type: DataTypes.STRING(200), allowNull: false }, description: { type: DataTypes.TEXT, allowNull: true }, category_id: fk('categories'), brand_id: fk('brands', true), unit_id: fk('units'),
    cost_price: money(), selling_price: money(), minimum_stock: qty(), maximum_stock: qty(true), reorder_point: qty(), tracking_type: { type: enumType('NORMAL', 'LOT', 'SERIAL'), allowNull: false, defaultValue: 'NORMAL' },
    status: { type: enumType('ACTIVE', 'INACTIVE', 'DISCONTINUED'), allowNull: false, defaultValue: 'ACTIVE' }, ...timestamps(), deleted_at: { type: DataTypes.DATE, allowNull: true },
  }],
  ['product_images', {
    id: id(), product_id: fk('products'), storage_key: { type: DataTypes.STRING(1024), allowNull: false }, original_name: { type: DataTypes.STRING(255), allowNull: false },
    mime_type: { type: DataTypes.STRING(100), allowNull: false }, size_bytes: { type: BIGINT, allowNull: false }, sort_order: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    is_primary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, ...timestamps(),
  }],
  ['product_suppliers', {
    product_id: { ...fk('products'), primaryKey: true }, supplier_id: { ...fk('suppliers'), primaryKey: true }, supplier_sku: { type: DataTypes.STRING(64), allowNull: true },
    unit_cost: money(true), lead_time_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }, is_preferred: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, ...timestamps(),
  }],
  ['inventory_lots', {
    id: id(), product_id: fk('products'), lot_number: { type: DataTypes.STRING(100), allowNull: false }, manufacture_date: { type: DataTypes.DATEONLY, allowNull: true },
    expiration_date: { type: DataTypes.DATEONLY, allowNull: true }, supplier_id: fk('suppliers', true), status: { type: enumType('ACTIVE', 'QUARANTINED', 'EXPIRED', 'CLOSED'), allowNull: false, defaultValue: 'ACTIVE' },
    remark: { type: DataTypes.TEXT, allowNull: true }, ...timestamps(),
  }],
  ['inventory_serials', {
    id: id(), product_id: fk('products'), serial_number: { type: DataTypes.STRING(160), allowNull: false }, lot_id: fk('inventory_lots', true), warehouse_id: fk('warehouses', true),
    location_id: fk('warehouse_locations', true), status: { type: enumType('IN_STOCK', 'RESERVED', 'IN_TRANSIT', 'SOLD', 'DAMAGED', 'LOST', 'RETIRED'), allowNull: false, defaultValue: 'IN_STOCK' },
    received_at: { type: DataTypes.DATE, allowNull: true }, remark: { type: DataTypes.TEXT, allowNull: true }, ...timestamps(),
  }],
  ['inventory_balances', {
    id: id(), product_id: fk('products'), warehouse_id: fk('warehouses'),
    // These nullable FKs feed stored generated columns for the balance's unique dimension key.
    // RESTRICT avoids FK actions trying to change generated-column inputs during a cascade.
    location_id: restrictedFk('warehouse_locations', true), lot_id: restrictedFk('inventory_lots', true), serial_id: restrictedFk('inventory_serials', true),
    quantity_on_hand: qty(), quantity_reserved: qty(), quantity_in_transit: qty(), average_unit_cost: money(), version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, ...timestamps(),
  }],
  ['stock_documents', {
    id: id(), document_number: { type: DataTypes.STRING(40), allowNull: false, unique: true }, document_type: { type: enumType('OPENING', 'STOCK_IN', 'STOCK_OUT', 'RETURN_IN', 'RETURN_OUT', 'ADJUSTMENT'), allowNull: false },
    status: { type: enumType('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' }, warehouse_id: fk('warehouses'), supplier_id: fk('suppliers', true),
    reference_number: { type: DataTypes.STRING(100), allowNull: true }, transaction_date: { type: DataTypes.DATE, allowNull: false }, recipient: { type: DataTypes.STRING(160), allowNull: true }, reason: { type: DataTypes.STRING(500), allowNull: true },
    remark: { type: DataTypes.TEXT, allowNull: true }, attachment_keys: { type: DataTypes.JSON, allowNull: true }, created_by: fk('users'), approved_by: fk('users', true), approved_at: { type: DataTypes.DATE, allowNull: true },
    submitted_at: { type: DataTypes.DATE, allowNull: true }, rejected_by: fk('users', true), rejected_at: { type: DataTypes.DATE, allowNull: true }, rejection_reason: { type: DataTypes.STRING(500), allowNull: true },
    version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, ...timestamps(),
  }],
  ['stock_document_items', {
    id: id(), document_id: fk('stock_documents'), line_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, product_id: fk('products'), location_id: fk('warehouse_locations', true),
    lot_id: fk('inventory_lots', true), serial_id: fk('inventory_serials', true), quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, unit_cost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' },
    remark: { type: DataTypes.STRING(500), allowNull: true }, ...timestamps(),
  }],
  ['stock_transfers', {
    id: id(), document_number: { type: DataTypes.STRING(40), allowNull: false, unique: true }, source_warehouse_id: restrictedFk('warehouses'), destination_warehouse_id: restrictedFk('warehouses'),
    status: { type: enumType('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' }, transfer_date: { type: DataTypes.DATE, allowNull: false },
    remark: { type: DataTypes.TEXT, allowNull: true }, created_by: fk('users'), approved_by: fk('users', true), dispatched_by: fk('users', true), received_by: fk('users', true),
    approved_at: { type: DataTypes.DATE, allowNull: true }, dispatched_at: { type: DataTypes.DATE, allowNull: true }, received_at: { type: DataTypes.DATE, allowNull: true }, version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, ...timestamps(),
  }],
  ['stock_transfer_items', {
    id: id(), transfer_id: fk('stock_transfers'), line_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, product_id: fk('products'), source_location_id: fk('warehouse_locations', true),
    destination_location_id: fk('warehouse_locations', true), lot_id: fk('inventory_lots', true), serial_id: fk('inventory_serials', true), quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false },
    unit_cost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, remark: { type: DataTypes.STRING(500), allowNull: true }, ...timestamps(),
  }],
  ['stock_counts', {
    id: id(), document_number: { type: DataTypes.STRING(40), allowNull: false, unique: true }, warehouse_id: fk('warehouses'), status: { type: enumType('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
    snapshot_at: { type: DataTypes.DATE, allowNull: false }, remark: { type: DataTypes.TEXT, allowNull: true }, created_by: fk('users'), approved_by: fk('users', true), approved_at: { type: DataTypes.DATE, allowNull: true },
    rejected_by: fk('users', true), rejected_at: { type: DataTypes.DATE, allowNull: true }, rejection_reason: { type: DataTypes.STRING(500), allowNull: true }, version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, ...timestamps(),
  }],
  ['stock_count_items', {
    id: id(), count_id: fk('stock_counts'), line_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, product_id: fk('products'), location_id: fk('warehouse_locations', true), lot_id: fk('inventory_lots', true),
    serial_id: fk('inventory_serials', true), system_quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, counted_quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: true },
    variance_quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: true }, balance_version_at_snapshot: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, reason: { type: DataTypes.STRING(500), allowNull: true }, ...timestamps(),
  }],
  ['stock_movements', {
    id: id(), movement_key: { type: DataTypes.STRING(128), allowNull: false, unique: true }, movement_type: { type: enumType('OPENING', 'STOCK_IN', 'STOCK_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN_IN', 'RETURN_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL'), allowNull: false },
    product_id: fk('products'), warehouse_id: fk('warehouses'), location_id: fk('warehouse_locations', true), lot_id: fk('inventory_lots', true), serial_id: fk('inventory_serials', true),
    stock_document_id: restrictedFk('stock_documents', true), stock_document_item_id: restrictedFk('stock_document_items', true),
    stock_transfer_id: restrictedFk('stock_transfers', true), stock_transfer_item_id: restrictedFk('stock_transfer_items', true),
    stock_count_id: restrictedFk('stock_counts', true), stock_count_item_id: restrictedFk('stock_count_items', true),
    quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, balance_before: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, balance_after: { type: DataTypes.DECIMAL(20, 4), allowNull: false },
    unit_cost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, average_cost_after: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' },
    created_by: fk('users'), transaction_date: { type: DataTypes.DATE, allowNull: false }, remark: { type: DataTypes.STRING(500), allowNull: true }, created_at: createdAt(),
  }],
  ['notifications', {
    id: id(), user_id: fk('users'), category: { type: DataTypes.STRING(64), allowNull: false }, level: { type: enumType('INFO', 'WARNING', 'CRITICAL'), allowNull: false, defaultValue: 'INFO' },
    title: { type: DataTypes.STRING(200), allowNull: false }, message: { type: DataTypes.TEXT, allowNull: false }, data: { type: DataTypes.JSON, allowNull: true }, read_at: { type: DataTypes.DATE, allowNull: true }, ...timestamps(),
  }],
  ['audit_logs', {
    id: id(), actor_user_id: fk('users', true), action: { type: DataTypes.STRING(100), allowNull: false }, entity_type: { type: DataTypes.STRING(100), allowNull: false }, entity_id: { type: DataTypes.STRING(64), allowNull: true },
    old_values: { type: DataTypes.JSON, allowNull: true }, new_values: { type: DataTypes.JSON, allowNull: true }, ip_address: { type: DataTypes.BLOB('tiny'), allowNull: true }, user_agent: { type: DataTypes.STRING(512), allowNull: true }, request_id: { type: DataTypes.STRING(64), allowNull: true }, created_at: createdAt(),
  }],
  ['system_settings', {
    id: id(), setting_key: { type: DataTypes.STRING(120), allowNull: false, unique: true }, value: { type: DataTypes.JSON, allowNull: true }, is_encrypted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, description: { type: DataTypes.STRING(500), allowNull: true }, updated_by: fk('users', true), ...timestamps(),
  }],
  ['document_sequences', {
    id: id(), document_type: { type: DataTypes.STRING(40), allowNull: false }, scope_key: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'GLOBAL' }, period_key: { type: DataTypes.STRING(16), allowNull: false },
    prefix: { type: DataTypes.STRING(32), allowNull: false }, next_value: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 1 }, padding: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 6 }, ...timestamps(),
  }],
  ['idempotency_keys', {
    id: id(), actor_user_id: fk('users'), scope: { type: DataTypes.STRING(100), allowNull: false }, idempotency_key: { type: DataTypes.STRING(128), allowNull: false }, request_hash: { type: DataTypes.CHAR(64), allowNull: false },
    status: { type: enumType('PROCESSING', 'COMPLETED', 'FAILED'), allowNull: false, defaultValue: 'PROCESSING' }, response_code: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true }, response_body: { type: DataTypes.JSON, allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: false }, completed_at: { type: DataTypes.DATE, allowNull: true }, ...timestamps(),
  }],
  ['outbox_events', {
    id: id(), event_key: { type: DataTypes.STRING(128), allowNull: false, unique: true }, aggregate_type: { type: DataTypes.STRING(80), allowNull: false }, aggregate_id: { type: DataTypes.STRING(64), allowNull: false },
    event_type: { type: DataTypes.STRING(120), allowNull: false }, payload: { type: DataTypes.JSON, allowNull: false }, status: { type: enumType('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'), allowNull: false, defaultValue: 'PENDING' },
    attempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, available_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }, delivered_at: { type: DataTypes.DATE, allowNull: true }, last_error: { type: DataTypes.STRING(1000), allowNull: true }, ...timestamps(),
  }],
];

const indexes: Array<[string, string, string[], boolean?]> = [
  ['users', 'idx_users_status', ['status']],
  ['login_history', 'idx_login_history_user_created', ['user_id', 'created_at']],
  ['permissions', 'uq_permissions_module_action', ['module', 'action'], true],
  ['categories', 'idx_categories_parent', ['parent_id']], ['suppliers', 'idx_suppliers_status', ['status']],
  ['warehouse_locations', 'uq_location_warehouse_code', ['warehouse_id', 'code'], true],
  ['products', 'idx_products_name', ['name']], ['products', 'idx_products_category_status', ['category_id', 'status']],
  ['product_images', 'idx_product_images_sort', ['product_id', 'sort_order']], ['product_suppliers', 'idx_product_suppliers_supplier', ['supplier_id']],
  ['inventory_lots', 'uq_inventory_lot_product_number', ['product_id', 'lot_number'], true], ['inventory_lots', 'idx_inventory_lot_expiry', ['expiration_date']],
  ['inventory_serials', 'uq_inventory_serial_product_number', ['product_id', 'serial_number'], true], ['inventory_serials', 'idx_inventory_serial_location', ['warehouse_id', 'location_id', 'status']],
  ['inventory_balances', 'idx_inventory_warehouse_product', ['warehouse_id', 'product_id']],
  ['stock_documents', 'idx_stock_documents_status_date', ['status', 'transaction_date']], ['stock_documents', 'idx_stock_documents_warehouse', ['warehouse_id', 'transaction_date']],
  ['stock_document_items', 'uq_stock_document_line', ['document_id', 'line_number'], true], ['stock_document_items', 'idx_stock_document_item_product', ['product_id']],
  ['stock_transfers', 'idx_stock_transfers_status_date', ['status', 'transfer_date']], ['stock_transfers', 'idx_stock_transfers_source', ['source_warehouse_id', 'status']], ['stock_transfers', 'idx_stock_transfers_destination', ['destination_warehouse_id', 'status']],
  ['stock_transfer_items', 'uq_stock_transfer_line', ['transfer_id', 'line_number'], true], ['stock_transfer_items', 'idx_stock_transfer_item_product', ['product_id']],
  ['stock_counts', 'idx_stock_counts_status_snapshot', ['status', 'snapshot_at']], ['stock_counts', 'idx_stock_counts_warehouse', ['warehouse_id', 'snapshot_at']],
  ['stock_count_items', 'uq_stock_count_line', ['count_id', 'line_number'], true], ['stock_count_items', 'idx_stock_count_item_product', ['product_id']],
  ['stock_movements', 'idx_stock_movement_product_date', ['product_id', 'transaction_date']], ['stock_movements', 'idx_stock_movement_warehouse_date', ['warehouse_id', 'transaction_date']], ['stock_movements', 'idx_stock_movement_source_document', ['stock_document_id']], ['stock_movements', 'idx_stock_movement_source_transfer', ['stock_transfer_id']],
  ['notifications', 'idx_notifications_user_read_created', ['user_id', 'read_at', 'created_at']],
  ['audit_logs', 'idx_audit_entity_date', ['entity_type', 'entity_id', 'created_at']], ['audit_logs', 'idx_audit_actor_date', ['actor_user_id', 'created_at']],
  ['document_sequences', 'uq_document_sequence_scope_period', ['document_type', 'scope_key', 'period_key'], true],
  ['idempotency_keys', 'uq_idempotency_actor_scope_key', ['actor_user_id', 'scope', 'idempotency_key'], true], ['idempotency_keys', 'idx_idempotency_expiry', ['expires_at']],
  ['outbox_events', 'idx_outbox_status_available', ['status', 'available_at']], ['outbox_events', 'idx_outbox_aggregate', ['aggregate_type', 'aggregate_id']],
];

async function tableNames(queryInterface: QueryInterface): Promise<Set<string>> {
  const names = await queryInterface.showAllTables();
  return new Set(names.map((item) => typeof item === 'string' ? item : String((item as { tableName?: string }).tableName ?? item)).map((item) => item.toLowerCase()));
}

async function ensureIndex(queryInterface: QueryInterface, table: string, name: string, fields: string[], unique = false) {
  const existing = await queryInterface.showIndex(table) as Array<{ name?: string }>;
  if (!existing.some((item) => item.name === name)) {
    await queryInterface.addIndex(table, fields, { name, unique });
  }
}

async function ensureRestrictedForeignKey(
  queryInterface: QueryInterface,
  table: 'inventory_balances' | 'stock_transfers' | 'stock_movements',
  column: string,
  referencedTable: string,
  constraintName: string,
) {
  const foreignKeys = await queryInterface.sequelize.query<{
    CONSTRAINT_NAME: string;
    DELETE_RULE: string;
    UPDATE_RULE: string;
    REFERENCED_TABLE_NAME: string;
  }>(
    `SELECT rc.CONSTRAINT_NAME, rc.DELETE_RULE, rc.UPDATE_RULE, kcu.REFERENCED_TABLE_NAME
     FROM information_schema.REFERENTIAL_CONSTRAINTS rc
     JOIN information_schema.KEY_COLUMN_USAGE kcu
       ON kcu.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA
       AND kcu.TABLE_NAME = rc.TABLE_NAME
       AND kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
     WHERE rc.CONSTRAINT_SCHEMA = DATABASE()
       AND rc.TABLE_NAME = ?
       AND kcu.COLUMN_NAME = ?`,
    { replacements: [table, column], type: QueryTypes.SELECT },
  );

  if (foreignKeys.length > 1) {
    throw new Error(`Expected at most one ${table} foreign key for ${column}; found ${foreignKeys.length}`);
  }

  const current = foreignKeys[0];
  const isRestricted = (rule: string) => ['RESTRICT', 'NO ACTION'].includes(rule.toUpperCase());
  if (current?.REFERENCED_TABLE_NAME === referencedTable && isRestricted(current.DELETE_RULE) && isRestricted(current.UPDATE_RULE)) return;

  if (current) {
    const existingName = current.CONSTRAINT_NAME.replaceAll('`', '``');
    await queryInterface.sequelize.query(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${existingName}\``);
  }

  await queryInterface.sequelize.query(
    `ALTER TABLE \`${table}\`
     ADD CONSTRAINT \`${constraintName}\` FOREIGN KEY (\`${column}\`)
     REFERENCES \`${referencedTable}\` (id) ON UPDATE RESTRICT ON DELETE RESTRICT`,
  );
}

async function ensureCheck(queryInterface: QueryInterface, table: string, name: string, expression: string) {
  const rows = await queryInterface.sequelize.query<{ CONSTRAINT_NAME: string }>(
    'SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?',
    { replacements: [table, name], type: QueryTypes.SELECT },
  );
  if (rows.length === 0) {
    await queryInterface.sequelize.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${name}\` CHECK (${expression})`);
  }
}

async function ensureTrigger(queryInterface: QueryInterface, name: string, table: string, event: 'UPDATE' | 'DELETE') {
  const rows = await queryInterface.sequelize.query<{ Trigger: string }>(
    'SHOW TRIGGERS WHERE `Trigger` = ?',
    { replacements: [name], type: QueryTypes.SELECT },
  );
  if (rows.length === 0) {
    await queryInterface.sequelize.query(
      `CREATE TRIGGER \`${name}\` BEFORE ${event} ON \`${table}\` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '${table} is append-only'`,
    );
  }
}

export async function up(queryInterface: QueryInterface) {
  const existing = await tableNames(queryInterface);
  for (const [name, attributes] of [...tableDefinitions.slice(0, 9), ...remainingDefinitions]) {
    if (!existing.has(name)) {
      await queryInterface.createTable(name, attributes, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
      existing.add(name);
    }
  }
  // Join tables are created after their referenced tables and are part of the same initial migration.
  for (const [name, attributes] of tableDefinitions.slice(9)) {
    if (!existing.has(name)) {
      await queryInterface.createTable(name, attributes, { engine: 'InnoDB', charset: 'utf8mb4', collate: 'utf8mb4_0900_ai_ci' });
      existing.add(name);
    }
  }

  // Repair FK actions before adding generated keys or CHECKs that use those columns.
  // This upgrades a partially-created schema in place, without dropping tables or rows.
  const restrictedForeignKeys = [
    ['inventory_balances', 'location_id', 'warehouse_locations', 'fk_balance_location_restrict'],
    ['inventory_balances', 'lot_id', 'inventory_lots', 'fk_balance_lot_restrict'],
    ['inventory_balances', 'serial_id', 'inventory_serials', 'fk_balance_serial_restrict'],
    ['stock_transfers', 'source_warehouse_id', 'warehouses', 'fk_transfers_source_warehouse_restrict'],
    ['stock_transfers', 'destination_warehouse_id', 'warehouses', 'fk_transfers_destination_warehouse_restrict'],
    ['stock_movements', 'stock_document_id', 'stock_documents', 'fk_movements_document_restrict'],
    ['stock_movements', 'stock_document_item_id', 'stock_document_items', 'fk_movements_document_item_restrict'],
    ['stock_movements', 'stock_transfer_id', 'stock_transfers', 'fk_movements_transfer_restrict'],
    ['stock_movements', 'stock_transfer_item_id', 'stock_transfer_items', 'fk_movements_transfer_item_restrict'],
    ['stock_movements', 'stock_count_id', 'stock_counts', 'fk_movements_count_restrict'],
    ['stock_movements', 'stock_count_item_id', 'stock_count_items', 'fk_movements_count_item_restrict'],
  ] as const;
  for (const [table, column, referencedTable, constraintName] of restrictedForeignKeys) {
    await ensureRestrictedForeignKey(queryInterface, table, column, referencedTable, constraintName);
  }

  // Add generated sentinel keys so NULL tracking dimensions still participate in a unique balance key.
  const balanceColumns = await queryInterface.describeTable('inventory_balances');
  const generatedColumns: Array<[string, string]> = [
    ['location_key', 'location_id'], ['lot_key', 'lot_id'], ['serial_key', 'serial_id'],
  ];
  for (const [key, source] of generatedColumns) {
    if (!(key in balanceColumns)) {
      await queryInterface.sequelize.query(`ALTER TABLE inventory_balances ADD COLUMN \`${key}\` BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(\`${source}\`, 0)) STORED`);
    }
  }
  if (!('serial_only_key' in balanceColumns)) {
    await queryInterface.sequelize.query('ALTER TABLE inventory_balances ADD COLUMN `serial_only_key` BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN `serial_id` IS NOT NULL THEN `serial_id` ELSE NULL END) STORED');
  }
  for (const [table, name, fields, unique] of indexes) await ensureIndex(queryInterface, table, name, fields, unique);
  await ensureIndex(queryInterface, 'inventory_balances', 'uq_inventory_dimension', ['product_id', 'warehouse_id', 'location_key', 'lot_key', 'serial_key'], true);
  await ensureIndex(queryInterface, 'inventory_balances', 'uq_inventory_serial_balance', ['serial_only_key'], true);

  await ensureCheck(queryInterface, 'inventory_balances', 'chk_inventory_balance_nonnegative', 'quantity_on_hand >= 0 AND quantity_reserved >= 0 AND quantity_in_transit >= 0 AND quantity_reserved <= quantity_on_hand');
  await ensureCheck(queryInterface, 'products', 'chk_product_stock_thresholds', 'minimum_stock >= 0 AND reorder_point >= 0 AND (maximum_stock IS NULL OR maximum_stock >= minimum_stock)');
  await ensureCheck(queryInterface, 'inventory_lots', 'chk_inventory_lot_dates', 'manufacture_date IS NULL OR expiration_date IS NULL OR manufacture_date <= expiration_date');
  await ensureCheck(queryInterface, 'stock_document_items', 'chk_stock_document_item_values', 'quantity > 0 AND unit_cost >= 0');
  await ensureCheck(queryInterface, 'stock_transfer_items', 'chk_stock_transfer_item_values', 'quantity > 0 AND unit_cost >= 0');
  await ensureCheck(queryInterface, 'stock_transfers', 'chk_stock_transfer_different_warehouses', 'source_warehouse_id <> destination_warehouse_id');
  await ensureCheck(queryInterface, 'stock_count_items', 'chk_stock_count_item_values', 'system_quantity >= 0 AND (counted_quantity IS NULL OR counted_quantity >= 0)');
  await ensureCheck(queryInterface, 'stock_count_items', 'chk_stock_count_variance', '(counted_quantity IS NULL AND variance_quantity IS NULL) OR (counted_quantity IS NOT NULL AND variance_quantity IS NOT NULL AND variance_quantity = counted_quantity - system_quantity)');
  await ensureCheck(queryInterface, 'stock_movements', 'chk_stock_movement_single_source', '((stock_document_id IS NOT NULL) + (stock_transfer_id IS NOT NULL) + (stock_count_id IS NOT NULL) = 1) AND ((stock_document_id IS NOT NULL) = (stock_document_item_id IS NOT NULL)) AND ((stock_transfer_id IS NOT NULL) = (stock_transfer_item_id IS NOT NULL)) AND ((stock_count_id IS NOT NULL) = (stock_count_item_id IS NOT NULL))');
  await ensureCheck(queryInterface, 'stock_movements', 'chk_stock_movement_quantities', 'quantity > 0 AND balance_before >= 0 AND balance_after >= 0');

  await ensureTrigger(queryInterface, 'stock_movements_no_update', 'stock_movements', 'UPDATE');
  await ensureTrigger(queryInterface, 'stock_movements_no_delete', 'stock_movements', 'DELETE');
  await ensureTrigger(queryInterface, 'audit_logs_no_update', 'audit_logs', 'UPDATE');
  await ensureTrigger(queryInterface, 'audit_logs_no_delete', 'audit_logs', 'DELETE');
}

export async function down(queryInterface: QueryInterface) {
  const databaseName = process.env.DB_NAME ?? '';
  if (process.env.NODE_ENV !== 'development'
    || !/^smart_stock_test_[a-z0-9_]+$/i.test(databaseName)
    || process.env.SMART_STOCK_ALLOW_DESTRUCTIVE_ROLLBACK !== 'true') {
    throw new Error('Rollback requires NODE_ENV=development, a fresh smart_stock_test_* database, and SMART_STOCK_ALLOW_DESTRUCTIVE_ROLLBACK=true');
  }

  const names = [...tableDefinitions.map(([name]) => name), ...remainingDefinitions.map(([name]) => name)];
  const allowedTables = new Set([...names, 'schema_migrations']);
  const existing = await tableNames(queryInterface);
  const unexpected = [...existing].filter((name) => !allowedTables.has(name));
  if (unexpected.length > 0) throw new Error(`Rollback refused because the database has unrelated tables: ${unexpected.join(', ')}`);
  for (const name of names) {
    if (!existing.has(name)) continue;
    const rows = await queryInterface.sequelize.query<{ row_count: string | number }>(
      `SELECT COUNT(*) AS row_count FROM \`${name}\``,
      { type: QueryTypes.SELECT },
    );
    if (Number(rows[0]?.row_count ?? 0) > 0) {
      throw new Error(`Rollback refused because ${name} contains data; use only a fresh empty test database`);
    }
  }

  await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS stock_movements_no_update');
  await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS stock_movements_no_delete');
  await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS audit_logs_no_update');
  await queryInterface.sequelize.query('DROP TRIGGER IF EXISTS audit_logs_no_delete');
  for (const name of names.reverse()) if (existing.has(name)) await queryInterface.dropTable(name);
  if (existing.has('schema_migrations')) {
    await queryInterface.sequelize.query('DELETE FROM schema_migrations WHERE name = ?', { replacements: ['20261214000100-initial-schema'] });
  }
}

export default { up, down };
