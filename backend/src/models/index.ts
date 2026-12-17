import { DataTypes, Model } from 'sequelize';
import type { ModelAttributeColumnOptions, ModelOptions as SequelizeModelOptions } from 'sequelize';
import sequelize from '../config/database.js';

// The attributes are defined once here and mirrored by the initial migration.
// MySQL DECIMAL and BIGINT values are intentionally returned as strings.
type ModelAttributes = Record<string, ModelAttributeColumnOptions>;
const define = (name: string, attributes: ModelAttributes, options: SequelizeModelOptions<Model> = {}) =>
  sequelize.define<Model>(name, Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, { ...value }])) as ModelAttributes, {
    tableName: name,
    underscored: true,
    freezeTableName: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    ...options,
  });

export const RoleCode = ['SUPER_ADMIN', 'ADMIN', 'WAREHOUSE_MANAGER', 'STOCK_STAFF', 'AUDITOR', 'VIEWER'] as const;
export const TrackingType = ['NORMAL', 'LOT', 'SERIAL'] as const;
export const ProductStatus = ['ACTIVE', 'INACTIVE', 'DISCONTINUED'] as const;
export const DocumentStatus = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const TransferStatus = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'] as const;
export const CountStatus = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const MovementType = ['OPENING', 'STOCK_IN', 'STOCK_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN_IN', 'RETURN_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL'] as const;

const id = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false };
const foreignId = (allowNull = false) => ({ type: DataTypes.BIGINT.UNSIGNED, allowNull });
const code = (length = 64) => ({ type: DataTypes.STRING(length), allowNull: false });
const qty = (allowNull = false) => ({ type: DataTypes.DECIMAL(20, 4), allowNull, defaultValue: allowNull ? undefined : '0.0000' });
const money = (allowNull = false) => ({ type: DataTypes.DECIMAL(19, 4), allowNull, defaultValue: allowNull ? undefined : '0.0000' });

export const User = define('users', {
  id, name: { type: DataTypes.STRING(160), allowNull: false }, email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
  passwordHash: { type: DataTypes.STRING(255), allowNull: false }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE', 'LOCKED'), allowNull: false, defaultValue: 'ACTIVE' },
  lastLoginAt: { type: DataTypes.DATE, allowNull: true }, passwordChangedAt: { type: DataTypes.DATE, allowNull: true },
}, { indexes: [{ name: 'idx_users_status', fields: ['status'] }], paranoid: true, deletedAt: 'deleted_at' });

export const Customer = define('customers', {
  id, phoneCiphertext: { type: DataTypes.TEXT, allowNull: false }, phoneBlindIndex: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
  pinHash: { type: DataTypes.STRING(255), allowNull: false }, displayNameCiphertext: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.ENUM('ACTIVE', 'LOCKED', 'DISABLED'), allowNull: false, defaultValue: 'ACTIVE' }, forcePinChange: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  failedLoginCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, lockedUntil: { type: DataTypes.DATE, allowNull: true }, lastLoginAt: { type: DataTypes.DATE, allowNull: true },
  privacyConsentAt: { type: DataTypes.DATE, allowNull: false },
});
export const CustomerAddress = define('customer_addresses', {
  id, customerId: foreignId(), label: { type: DataTypes.STRING(80), allowNull: false }, recipientCiphertext: { type: DataTypes.TEXT, allowNull: false },
  phoneCiphertext: { type: DataTypes.TEXT, allowNull: false }, addressCiphertext: { type: DataTypes.TEXT, allowNull: false }, provinceCode: code(2), districtCode: code(4), subdistrictCode: code(6), postalCode: code(5),
  isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
});
export const CustomerSession = define('customer_sessions', {
  id, customerId: foreignId(), tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true }, expiresAt: { type: DataTypes.DATE, allowNull: false }, revokedAt: { type: DataTypes.DATE, allowNull: true }, userAgent: { type: DataTypes.STRING(512), allowNull: true }, ipHash: { type: DataTypes.CHAR(64), allowNull: true },
});
export const CustomerLoginAttempt = define('customer_login_attempts', {
  id, customerId: foreignId(true), phoneBlindIndex: { type: DataTypes.CHAR(64), allowNull: false }, ipHash: { type: DataTypes.CHAR(64), allowNull: true }, outcome: { type: DataTypes.ENUM('SUCCESS', 'INVALID', 'LOCKED', 'RATE_LIMITED'), allowNull: false }, createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { timestamps: false, createdAt: 'created_at' });

export const Role = define('roles', { id, code: { type: DataTypes.STRING(40), allowNull: false, unique: true }, name: { type: DataTypes.STRING(100), allowNull: false }, description: { type: DataTypes.STRING(500), allowNull: true }, isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false } });
export const Permission = define('permissions', { id, code: { type: DataTypes.STRING(100), allowNull: false, unique: true }, module: { type: DataTypes.STRING(64), allowNull: false }, action: { type: DataTypes.STRING(32), allowNull: false }, description: { type: DataTypes.STRING(500), allowNull: true } }, { indexes: [{ name: 'uq_permissions_module_action', unique: true, fields: ['module', 'action'] }] });
export const UserRole = define('user_roles', { userId: { ...foreignId(), primaryKey: true }, roleId: { ...foreignId(), primaryKey: true }, assignedBy: foreignId(true), assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { timestamps: false });
export const RolePermission = define('role_permissions', { roleId: { ...foreignId(), primaryKey: true }, permissionId: { ...foreignId(), primaryKey: true }, grantedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { timestamps: false });
export const UserWarehouse = define('user_warehouses', { userId: { ...foreignId(), primaryKey: true }, warehouseId: { ...foreignId(), primaryKey: true }, grantedBy: foreignId(true), grantedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { timestamps: false });

export const RefreshToken = define('refresh_tokens', {
  id, userId: foreignId(), tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true }, familyId: { type: DataTypes.UUID, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false }, revokedAt: { type: DataTypes.DATE, allowNull: true }, replacedByTokenId: foreignId(true),
  userAgent: { type: DataTypes.STRING(512), allowNull: true }, ipAddress: { type: DataTypes.BLOB('tiny'), allowNull: true },
}, { indexes: [{ name: 'idx_refresh_user_expiry', fields: ['user_id', 'expires_at'] }, { name: 'idx_refresh_family', fields: ['family_id'] }] });
export const LoginHistory = define('login_history', { id, userId: foreignId(), outcome: { type: DataTypes.STRING(32), allowNull: false }, ipHash: { type: DataTypes.CHAR(64), allowNull: true }, createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { timestamps: false, indexes: [{ name: 'idx_login_history_user_created', fields: ['user_id', 'created_at'] }] });

export const Category = define('categories', { id, code: { ...code(48), unique: true }, name: { type: DataTypes.STRING(160), allowNull: false }, description: { type: DataTypes.TEXT, allowNull: true }, parentId: foreignId(true), status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { indexes: [{ name: 'idx_categories_parent', fields: ['parent_id'] }], paranoid: true, deletedAt: 'deleted_at' });
export const Brand = define('brands', { id, code: { ...code(48), unique: true }, name: { type: DataTypes.STRING(160), allowNull: false }, logoKey: { type: DataTypes.STRING(1024), allowNull: true }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { paranoid: true, deletedAt: 'deleted_at' });
export const Supplier = define('suppliers', { id, code: { ...code(48), unique: true }, companyName: { type: DataTypes.STRING(200), allowNull: false }, contactPerson: { type: DataTypes.STRING(160), allowNull: true }, phone: { type: DataTypes.STRING(40), allowNull: true }, email: { type: DataTypes.STRING(254), allowNull: true }, address: { type: DataTypes.TEXT, allowNull: true }, taxId: { type: DataTypes.STRING(40), allowNull: true, unique: true }, creditTermDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, remark: { type: DataTypes.TEXT, allowNull: true }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { paranoid: true, deletedAt: 'deleted_at', indexes: [{ name: 'idx_suppliers_status', fields: ['status'] }] });
export const Unit = define('units', { id, code: { ...code(24), unique: true }, name: { type: DataTypes.STRING(80), allowNull: false }, baseFactor: { type: DataTypes.DECIMAL(20, 8), allowNull: false, defaultValue: '1.00000000' }, abbreviation: { type: DataTypes.STRING(24), allowNull: false }, decimalPlaces: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 4 }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { paranoid: true, deletedAt: 'deleted_at' });
export const Warehouse = define('warehouses', { id, code: { ...code(32), unique: true }, name: { type: DataTypes.STRING(160), allowNull: false }, address: { type: DataTypes.TEXT, allowNull: true }, contactPerson: { type: DataTypes.STRING(160), allowNull: true }, phone: { type: DataTypes.STRING(40), allowNull: true }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { paranoid: true, deletedAt: 'deleted_at' });
export const WarehouseLocation = define('warehouse_locations', { id, warehouseId: foreignId(), code: { ...code(64) }, zone: { type: DataTypes.STRING(32), allowNull: true }, rack: { type: DataTypes.STRING(32), allowNull: true }, shelf: { type: DataTypes.STRING(32), allowNull: true }, bin: { type: DataTypes.STRING(32), allowNull: true }, status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' } }, { indexes: [{ name: 'uq_location_warehouse_code', unique: true, fields: ['warehouse_id', 'code'] }], paranoid: true, deletedAt: 'deleted_at' });

export const Product = define('products', {
  id, sku: { type: DataTypes.STRING(64), allowNull: false, unique: true }, barcode: { type: DataTypes.STRING(128), allowNull: true, unique: true },
  name: { type: DataTypes.STRING(200), allowNull: false }, description: { type: DataTypes.TEXT, allowNull: true }, categoryId: foreignId(), brandId: foreignId(true), unitId: foreignId(),
  costPrice: money(), sellingPrice: money(), minimumStock: qty(), maximumStock: qty(true), reorderPoint: qty(),
  trackingType: { type: DataTypes.ENUM(...TrackingType), allowNull: false, defaultValue: 'NORMAL' }, status: { type: DataTypes.ENUM(...ProductStatus), allowNull: false, defaultValue: 'ACTIVE' }, options: { type: DataTypes.JSON, allowNull: true },
}, { indexes: [{ name: 'idx_products_name', fields: ['name'] }, { name: 'idx_products_category_status', fields: ['category_id', 'status'] }], paranoid: true, deletedAt: 'deleted_at' });
export const ProductVariant = define('product_variants', {
  id, productId: foreignId(), sku: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  color: { type: DataTypes.STRING(80), allowNull: true }, size: { type: DataTypes.STRING(80), allowNull: true },
  costPrice: money(true), sellingPrice: money(true), status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
}, { indexes: [{ name: 'idx_product_variants_product', fields: ['product_id'] }, { name: 'idx_product_variants_option', fields: ['product_id', 'color', 'size'] }] });
export const ProductImage = define('product_images', { id, productId: foreignId(), storageKey: { type: DataTypes.STRING(1024), allowNull: false }, originalName: { type: DataTypes.STRING(255), allowNull: false }, mimeType: { type: DataTypes.STRING(100), allowNull: false }, sizeBytes: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false }, sortOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, isPrimary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, color: { type: DataTypes.STRING(80), allowNull: true } }, { createdAt: 'createdAt', updatedAt: 'updatedAt', indexes: [{ name: 'idx_product_images_sort', fields: ['product_id', 'sort_order'] }] });
export const ProductSupplier = define('product_suppliers', { productId: { ...foreignId(), primaryKey: true }, supplierId: { ...foreignId(), primaryKey: true }, supplierSku: { type: DataTypes.STRING(64), allowNull: true }, unitCost: money(true), leadTimeDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true }, isPreferred: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false } }, { timestamps: true, createdAt: 'created_at', updatedAt: 'updated_at', indexes: [{ name: 'idx_product_suppliers_supplier', fields: ['supplier_id'] }] });

export const InventoryLot = define('inventory_lots', { id, productId: foreignId(), lotNumber: { type: DataTypes.STRING(100), allowNull: false }, manufactureDate: { type: DataTypes.DATEONLY, allowNull: true }, expirationDate: { type: DataTypes.DATEONLY, allowNull: true }, supplierId: foreignId(true), status: { type: DataTypes.ENUM('ACTIVE', 'QUARANTINED', 'EXPIRED', 'CLOSED'), allowNull: false, defaultValue: 'ACTIVE' }, remark: { type: DataTypes.TEXT, allowNull: true } }, { indexes: [{ name: 'uq_inventory_lot_product_number', unique: true, fields: ['product_id', 'lot_number'] }, { name: 'idx_inventory_lot_expiry', fields: ['expiration_date'] }] });
export const InventorySerial = define('inventory_serials', { id, productId: foreignId(), serialNumber: { type: DataTypes.STRING(160), allowNull: false }, lotId: foreignId(true), warehouseId: foreignId(true), locationId: foreignId(true), status: { type: DataTypes.ENUM('IN_STOCK', 'RESERVED', 'IN_TRANSIT', 'SOLD', 'DAMAGED', 'LOST', 'RETIRED'), allowNull: false, defaultValue: 'IN_STOCK' }, receivedAt: { type: DataTypes.DATE, allowNull: true }, remark: { type: DataTypes.TEXT, allowNull: true } }, { indexes: [{ name: 'uq_inventory_serial_product_number', unique: true, fields: ['product_id', 'serial_number'] }, { name: 'idx_inventory_serial_location', fields: ['warehouse_id', 'location_id', 'status'] }] });
export const InventoryBalance = define('inventory_balances', {
  id, productId: foreignId(), variantId: foreignId(true), warehouseId: foreignId(), locationId: foreignId(true), lotId: foreignId(true), serialId: foreignId(true),
  quantityOnHand: qty(), quantityReserved: qty(), quantityInTransit: qty(), averageUnitCost: money(), version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
}, { indexes: [{ name: 'uq_inventory_dimension', unique: true, fields: ['product_id', 'warehouse_id', 'location_key', 'lot_key', 'serial_key'] }, { name: 'uq_inventory_serial_balance', unique: true, fields: ['serial_only_key'] }, { name: 'idx_inventory_warehouse_product', fields: ['warehouse_id', 'product_id'] }] });

export const StockDocument = define('stock_documents', {
  id, documentNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true }, documentType: { type: DataTypes.ENUM('OPENING', 'STOCK_IN', 'STOCK_OUT', 'RETURN_IN', 'RETURN_OUT', 'ADJUSTMENT'), allowNull: false },
  status: { type: DataTypes.ENUM(...DocumentStatus), allowNull: false, defaultValue: 'DRAFT' }, warehouseId: foreignId(), supplierId: foreignId(true), referenceNumber: { type: DataTypes.STRING(100), allowNull: true }, transactionDate: { type: DataTypes.DATE, allowNull: false },
  recipient: { type: DataTypes.STRING(160), allowNull: true }, reason: { type: DataTypes.STRING(500), allowNull: true }, remark: { type: DataTypes.TEXT, allowNull: true }, attachmentKeys: { type: DataTypes.JSON, allowNull: true },
  createdBy: foreignId(), approvedBy: foreignId(true), approvedAt: { type: DataTypes.DATE, allowNull: true }, submittedAt: { type: DataTypes.DATE, allowNull: true }, rejectedBy: foreignId(true), rejectedAt: { type: DataTypes.DATE, allowNull: true }, rejectionReason: { type: DataTypes.STRING(500), allowNull: true }, version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
}, { indexes: [{ name: 'idx_stock_documents_status_date', fields: ['status', 'transaction_date'] }, { name: 'idx_stock_documents_warehouse', fields: ['warehouse_id', 'transaction_date'] }] });
export const StockDocumentItem = define('stock_document_items', { id, documentId: foreignId(), lineNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, productId: foreignId(), variantId: foreignId(true), locationId: foreignId(true), lotId: foreignId(true), serialId: foreignId(true), quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, unitCost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, remark: { type: DataTypes.STRING(500), allowNull: true } }, { indexes: [{ name: 'uq_stock_document_line', unique: true, fields: ['document_id', 'line_number'] }, { name: 'idx_stock_document_item_product', fields: ['product_id'] }] });
export const StockDocumentItemSerialInput = define('stock_document_item_serial_inputs', {
  id, stockDocumentItemId: foreignId(), serialNumber: { type: DataTypes.STRING(160), allowNull: false },
}, { indexes: [{ name: 'uq_doc_item_serial_input_item_number', unique: true, fields: ['stock_document_item_id', 'serial_number'] }] });

export const StockTransfer = define('stock_transfers', { id, documentNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true }, sourceWarehouseId: foreignId(), destinationWarehouseId: foreignId(), status: { type: DataTypes.ENUM(...TransferStatus), allowNull: false, defaultValue: 'DRAFT' }, transferDate: { type: DataTypes.DATE, allowNull: false }, remark: { type: DataTypes.TEXT, allowNull: true }, createdBy: foreignId(), approvedBy: foreignId(true), dispatchedBy: foreignId(true), receivedBy: foreignId(true), approvedAt: { type: DataTypes.DATE, allowNull: true }, dispatchedAt: { type: DataTypes.DATE, allowNull: true }, receivedAt: { type: DataTypes.DATE, allowNull: true }, version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 } }, { indexes: [{ name: 'idx_stock_transfers_status_date', fields: ['status', 'transfer_date'] }, { name: 'idx_stock_transfers_source', fields: ['source_warehouse_id', 'status'] }, { name: 'idx_stock_transfers_destination', fields: ['destination_warehouse_id', 'status'] }] });
export const StockTransferItem = define('stock_transfer_items', { id, transferId: foreignId(), lineNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, productId: foreignId(), sourceLocationId: foreignId(true), destinationLocationId: foreignId(true), lotId: foreignId(true), serialId: foreignId(true), quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, unitCost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, remark: { type: DataTypes.STRING(500), allowNull: true } }, { indexes: [{ name: 'uq_stock_transfer_line', unique: true, fields: ['transfer_id', 'line_number'] }, { name: 'idx_stock_transfer_item_product', fields: ['product_id'] }] });

export const StockCount = define('stock_counts', { id, documentNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true }, warehouseId: foreignId(), status: { type: DataTypes.ENUM(...CountStatus), allowNull: false, defaultValue: 'DRAFT' }, snapshotAt: { type: DataTypes.DATE, allowNull: false }, remark: { type: DataTypes.TEXT, allowNull: true }, createdBy: foreignId(), approvedBy: foreignId(true), approvedAt: { type: DataTypes.DATE, allowNull: true }, rejectedBy: foreignId(true), rejectedAt: { type: DataTypes.DATE, allowNull: true }, rejectionReason: { type: DataTypes.STRING(500), allowNull: true }, version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 } }, { indexes: [{ name: 'idx_stock_counts_status_snapshot', fields: ['status', 'snapshot_at'] }, { name: 'idx_stock_counts_warehouse', fields: ['warehouse_id', 'snapshot_at'] }] });
export const StockCountItem = define('stock_count_items', { id, countId: foreignId(), lineNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, productId: foreignId(), locationId: foreignId(true), lotId: foreignId(true), serialId: foreignId(true), systemQuantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, countedQuantity: { type: DataTypes.DECIMAL(20, 4), allowNull: true }, varianceQuantity: { type: DataTypes.DECIMAL(20, 4), allowNull: true }, balanceVersionAtSnapshot: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, reason: { type: DataTypes.STRING(500), allowNull: true } }, { indexes: [{ name: 'uq_stock_count_line', unique: true, fields: ['count_id', 'line_number'] }, { name: 'idx_stock_count_item_product', fields: ['product_id'] }] });

export const StockMovement = define('stock_movements', {
  id, movementKey: { type: DataTypes.STRING(128), allowNull: false, unique: true }, movementType: { type: DataTypes.ENUM(...MovementType), allowNull: false }, productId: foreignId(), variantId: foreignId(true), warehouseId: foreignId(), locationId: foreignId(true), lotId: foreignId(true), serialId: foreignId(true),
  stockDocumentId: foreignId(true), stockDocumentItemId: foreignId(true), stockTransferId: foreignId(true), stockTransferItemId: foreignId(true), stockCountId: foreignId(true), stockCountItemId: foreignId(true),
  quantity: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, balanceBefore: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, balanceAfter: { type: DataTypes.DECIMAL(20, 4), allowNull: false }, unitCost: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, averageCostAfter: { type: DataTypes.DECIMAL(19, 4), allowNull: false, defaultValue: '0.0000' }, createdBy: foreignId(), transactionDate: { type: DataTypes.DATE, allowNull: false }, remark: { type: DataTypes.STRING(500), allowNull: true }, createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { timestamps: false, createdAt: false, updatedAt: false, indexes: [{ name: 'idx_stock_movement_product_date', fields: ['product_id', 'transaction_date'] }, { name: 'idx_stock_movement_warehouse_date', fields: ['warehouse_id', 'transaction_date'] }, { name: 'idx_stock_movement_source_document', fields: ['stock_document_id'] }, { name: 'idx_stock_movement_source_transfer', fields: ['stock_transfer_id'] }] });

export const Notification = define('notifications', { id, userId: foreignId(), category: { type: DataTypes.STRING(64), allowNull: false }, level: { type: DataTypes.ENUM('INFO', 'WARNING', 'CRITICAL'), allowNull: false, defaultValue: 'INFO' }, title: { type: DataTypes.STRING(200), allowNull: false }, message: { type: DataTypes.TEXT, allowNull: false }, data: { type: DataTypes.JSON, allowNull: true }, readAt: { type: DataTypes.DATE, allowNull: true } }, { indexes: [{ name: 'idx_notifications_user_read_created', fields: ['user_id', 'read_at', 'created_at'] }] });
export const AuditLog = define('audit_logs', { id, actorUserId: foreignId(true), action: { type: DataTypes.STRING(100), allowNull: false }, entityType: { type: DataTypes.STRING(100), allowNull: false }, entityId: { type: DataTypes.STRING(64), allowNull: true }, oldValues: { type: DataTypes.JSON, allowNull: true }, newValues: { type: DataTypes.JSON, allowNull: true }, ipAddress: { type: DataTypes.BLOB('tiny'), allowNull: true }, userAgent: { type: DataTypes.STRING(512), allowNull: true }, requestId: { type: DataTypes.STRING(64), allowNull: true }, createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { timestamps: false, indexes: [{ name: 'idx_audit_entity_date', fields: ['entity_type', 'entity_id', 'created_at'] }, { name: 'idx_audit_actor_date', fields: ['actor_user_id', 'created_at'] }] });
export const SystemSetting = define('system_settings', { id, settingKey: { type: DataTypes.STRING(120), allowNull: false, unique: true }, value: { type: DataTypes.JSON, allowNull: true }, isEncrypted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, description: { type: DataTypes.STRING(500), allowNull: true }, updatedBy: foreignId(true) });
export const DocumentSequence = define('document_sequences', { id, documentType: { type: DataTypes.STRING(40), allowNull: false }, scopeKey: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'GLOBAL' }, periodKey: { type: DataTypes.STRING(16), allowNull: false }, prefix: { type: DataTypes.STRING(32), allowNull: false }, nextValue: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 1 }, padding: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 6 } }, { indexes: [{ name: 'uq_document_sequence_scope_period', unique: true, fields: ['document_type', 'scope_key', 'period_key'] }] });
export const IdempotencyKey = define('idempotency_keys', { id, actorUserId: foreignId(), scope: { type: DataTypes.STRING(100), allowNull: false }, idempotencyKey: { type: DataTypes.STRING(128), allowNull: false }, requestHash: { type: DataTypes.CHAR(64), allowNull: false }, status: { type: DataTypes.ENUM('PROCESSING', 'COMPLETED', 'FAILED'), allowNull: false, defaultValue: 'PROCESSING' }, responseCode: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true }, responseBody: { type: DataTypes.JSON, allowNull: true }, expiresAt: { type: DataTypes.DATE, allowNull: false }, completedAt: { type: DataTypes.DATE, allowNull: true } }, { indexes: [{ name: 'uq_idempotency_actor_scope_key', unique: true, fields: ['actor_user_id', 'scope', 'idempotency_key'] }, { name: 'idx_idempotency_expiry', fields: ['expires_at'] }] });
export const OutboxEvent = define('outbox_events', { id, eventKey: { type: DataTypes.STRING(128), allowNull: false, unique: true }, aggregateType: { type: DataTypes.STRING(80), allowNull: false }, aggregateId: { type: DataTypes.STRING(64), allowNull: false }, eventType: { type: DataTypes.STRING(120), allowNull: false }, payload: { type: DataTypes.JSON, allowNull: false }, status: { type: DataTypes.ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'), allowNull: false, defaultValue: 'PENDING' }, attempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }, availableAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }, deliveredAt: { type: DataTypes.DATE, allowNull: true }, lastError: { type: DataTypes.STRING(1000), allowNull: true } }, { indexes: [{ name: 'idx_outbox_status_available', fields: ['status', 'available_at'] }, { name: 'idx_outbox_aggregate', fields: ['aggregate_type', 'aggregate_id'] }] });

export function associateModels() {
  User.belongsToMany(Role, { through: UserRole, as: 'roles', foreignKey: 'userId', otherKey: 'roleId' });
  Role.belongsToMany(User, { through: UserRole, as: 'users', foreignKey: 'roleId', otherKey: 'userId' });
  Role.belongsToMany(Permission, { through: RolePermission, as: 'permissions', foreignKey: 'roleId', otherKey: 'permissionId' });
  Permission.belongsToMany(Role, { through: RolePermission, as: 'roles', foreignKey: 'permissionId', otherKey: 'roleId' });
  User.belongsToMany(Warehouse, { through: UserWarehouse, as: 'warehouses', foreignKey: 'userId', otherKey: 'warehouseId' });
  Warehouse.belongsToMany(User, { through: UserWarehouse, as: 'users', foreignKey: 'warehouseId', otherKey: 'userId' });
  Category.belongsTo(Category, { as: 'parent', foreignKey: 'parentId' });
  Category.hasMany(Category, { as: 'children', foreignKey: 'parentId' });
  InventoryLot.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  InventoryLot.belongsTo(Supplier, { as: 'supplier', foreignKey: 'supplierId' });
  InventorySerial.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  InventorySerial.belongsTo(InventoryLot, { as: 'lot', foreignKey: 'lotId' });
  InventorySerial.belongsTo(Warehouse, { as: 'warehouse', foreignKey: 'warehouseId' });
  InventorySerial.belongsTo(WarehouseLocation, { as: 'location', foreignKey: 'locationId' });
  Product.belongsTo(Category, { as: 'category', foreignKey: 'categoryId' });
  Product.belongsTo(Brand, { as: 'brand', foreignKey: 'brandId' });
  Product.belongsTo(Unit, { as: 'unit', foreignKey: 'unitId' });
  Product.hasMany(ProductVariant, { as: 'variants', foreignKey: 'productId' });
  ProductVariant.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  Product.hasMany(ProductImage, { as: 'images', foreignKey: 'productId' });
  Product.belongsToMany(Supplier, { through: ProductSupplier, as: 'suppliers', foreignKey: 'productId', otherKey: 'supplierId' });
  Supplier.belongsToMany(Product, { through: ProductSupplier, as: 'products', foreignKey: 'supplierId', otherKey: 'productId' });
  Warehouse.hasMany(WarehouseLocation, { as: 'locations', foreignKey: 'warehouseId' });
  Product.hasMany(InventoryBalance, { as: 'balances', foreignKey: 'productId' });
  Warehouse.hasMany(InventoryBalance, { as: 'balances', foreignKey: 'warehouseId' });
  InventoryBalance.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  InventoryBalance.belongsTo(ProductVariant, { as: 'variant', foreignKey: 'variantId' });
  InventoryBalance.belongsTo(Warehouse, { as: 'warehouse', foreignKey: 'warehouseId' });
  InventoryBalance.belongsTo(WarehouseLocation, { as: 'location', foreignKey: 'locationId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  InventoryBalance.belongsTo(InventoryLot, { as: 'lot', foreignKey: 'lotId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  InventoryBalance.belongsTo(InventorySerial, { as: 'serial', foreignKey: 'serialId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockDocument.hasMany(StockDocumentItem, { as: 'items', foreignKey: 'documentId' });
  StockDocumentItem.belongsTo(StockDocument, { as: 'document', foreignKey: 'documentId' });
  StockDocumentItem.hasMany(StockDocumentItemSerialInput, { as: 'serialInputs', foreignKey: 'stockDocumentItemId', onUpdate: 'RESTRICT', onDelete: 'CASCADE' });
  StockDocumentItemSerialInput.belongsTo(StockDocumentItem, { as: 'stockDocumentItem', foreignKey: 'stockDocumentItemId', onUpdate: 'RESTRICT', onDelete: 'CASCADE' });
  StockDocument.belongsTo(Warehouse, { as: 'warehouse', foreignKey: 'warehouseId' });
  StockDocument.belongsTo(Supplier, { as: 'supplier', foreignKey: 'supplierId' });
  StockDocument.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
  StockDocument.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
  StockDocument.belongsTo(User, { as: 'rejector', foreignKey: 'rejectedBy' });
  StockDocumentItem.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  StockDocumentItem.belongsTo(ProductVariant, { as: 'variant', foreignKey: 'variantId' });
  StockDocumentItem.belongsTo(InventoryLot, { as: 'lot', foreignKey: 'lotId' });
  StockDocumentItem.belongsTo(InventorySerial, { as: 'serial', foreignKey: 'serialId' });
  StockTransfer.hasMany(StockTransferItem, { as: 'items', foreignKey: 'transferId' });
  StockTransferItem.belongsTo(StockTransfer, { as: 'transfer', foreignKey: 'transferId' });
  StockTransfer.belongsTo(Warehouse, { as: 'sourceWarehouse', foreignKey: 'sourceWarehouseId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockTransfer.belongsTo(Warehouse, { as: 'destinationWarehouse', foreignKey: 'destinationWarehouseId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockTransfer.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
  StockTransfer.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
  StockTransfer.belongsTo(User, { as: 'dispatcher', foreignKey: 'dispatchedBy' });
  StockTransfer.belongsTo(User, { as: 'receiver', foreignKey: 'receivedBy' });
  StockTransferItem.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  StockTransferItem.belongsTo(InventoryLot, { as: 'lot', foreignKey: 'lotId' });
  StockTransferItem.belongsTo(InventorySerial, { as: 'serial', foreignKey: 'serialId' });
  StockCount.hasMany(StockCountItem, { as: 'items', foreignKey: 'countId' });
  StockCountItem.belongsTo(StockCount, { as: 'count', foreignKey: 'countId' });
  StockCount.belongsTo(Warehouse, { as: 'warehouse', foreignKey: 'warehouseId' });
  StockCount.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
  StockCount.belongsTo(User, { as: 'approver', foreignKey: 'approvedBy' });
  StockCountItem.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  StockMovement.belongsTo(Product, { as: 'product', foreignKey: 'productId' });
  StockMovement.belongsTo(ProductVariant, { as: 'variant', foreignKey: 'variantId' });
  StockMovement.belongsTo(Warehouse, { as: 'warehouse', foreignKey: 'warehouseId' });
  StockMovement.belongsTo(StockDocument, { as: 'stockDocument', foreignKey: 'stockDocumentId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockMovement.belongsTo(StockDocumentItem, { as: 'stockDocumentItem', foreignKey: 'stockDocumentItemId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockMovement.belongsTo(StockTransfer, { as: 'stockTransfer', foreignKey: 'stockTransferId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockMovement.belongsTo(StockTransferItem, { as: 'stockTransferItem', foreignKey: 'stockTransferItemId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockMovement.belongsTo(StockCount, { as: 'stockCount', foreignKey: 'stockCountId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  StockMovement.belongsTo(StockCountItem, { as: 'stockCountItem', foreignKey: 'stockCountItemId', onUpdate: 'RESTRICT', onDelete: 'RESTRICT' });
  User.hasMany(RefreshToken, { as: 'refreshTokens', foreignKey: 'userId' });
  User.hasMany(LoginHistory, { as: 'loginHistory', foreignKey: 'userId' });
  User.hasMany(Notification, { as: 'notifications', foreignKey: 'userId' });
  User.hasMany(AuditLog, { as: 'auditEvents', foreignKey: 'actorUserId' });
  Customer.hasMany(CustomerAddress, { as: 'addresses', foreignKey: 'customerId' });
  CustomerAddress.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
  Customer.hasMany(CustomerSession, { as: 'sessions', foreignKey: 'customerId' });
  CustomerSession.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
  Customer.hasMany(CustomerLoginAttempt, { as: 'loginAttempts', foreignKey: 'customerId' });
  CustomerLoginAttempt.belongsTo(Customer, { as: 'customer', foreignKey: 'customerId' });
}

associateModels();

export const models = {
  User, Customer, CustomerAddress, CustomerSession, CustomerLoginAttempt, Role, Permission, UserRole, RolePermission, UserWarehouse, RefreshToken, LoginHistory,
  Category, Brand, Supplier, Unit, Warehouse, WarehouseLocation,
  Product, ProductImage, ProductSupplier,
  ProductVariant,
  InventoryBalance, InventoryLot, InventorySerial,
  StockDocument, StockDocumentItem, StockDocumentItemSerialInput, StockTransfer, StockTransferItem, StockCount, StockCountItem, StockMovement,
  Notification, AuditLog, SystemSetting, DocumentSequence, IdempotencyKey, OutboxEvent,
};

export default models;
