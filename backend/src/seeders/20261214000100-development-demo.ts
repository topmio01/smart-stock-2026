import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { QueryTypes } from 'sequelize';
import type { QueryInterface } from 'sequelize';

type Row = Record<string, unknown>;
type IdRow = { id: string | number; code?: string; sku?: string; email?: string; document_number?: string; line_number?: number; serial_number?: string; lot_number?: string; product_id?: string | number };

const now = () => new Date();
const timestamps = () => ({ created_at: now(), updated_at: now() });

async function insertIgnore(queryInterface: QueryInterface, table: string, rows: Row[]) {
  if (rows.length > 0) await queryInterface.bulkInsert(table, rows, { ignoreDuplicates: true } as never);
}

async function selectRows<T extends object>(queryInterface: QueryInterface, sql: string, replacements?: unknown[]): Promise<T[]> {
  return queryInterface.sequelize.query<T>(sql, { type: QueryTypes.SELECT, replacements });
}

async function removeLegacyDocumentGrants(queryInterface: QueryInterface) {
  await queryInterface.sequelize.query(
    `DELETE rp FROM role_permissions rp
     INNER JOIN roles r ON r.id = rp.role_id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE r.code IN (?, ?, ?, ?, ?, ?)
       AND p.code IN (?, ?, ?, ?)`,
    {
      replacements: [
        'SUPER_ADMIN', 'ADMIN', 'WAREHOUSE_MANAGER', 'STOCK_STAFF', 'AUDITOR', 'VIEWER',
        'documents.create', 'documents.submit', 'documents.approve', 'documents.reject',
      ],
    },
  );
}

async function replaceDemoModuleGrants(queryInterface: QueryInterface, modules: string[]) {
  const modulePlaceholders = modules.map(() => '?').join(', ');
  await queryInterface.sequelize.query(
    `DELETE rp FROM role_permissions rp
     INNER JOIN roles r ON r.id = rp.role_id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE r.code IN (?, ?, ?, ?, ?, ?)
       AND p.module IN (${modulePlaceholders})`,
    {
      replacements: [
        'SUPER_ADMIN', 'ADMIN', 'WAREHOUSE_MANAGER', 'STOCK_STAFF', 'AUDITOR', 'VIEWER',
        ...modules,
      ],
    },
  );
}

function decimal4(scaledValue: number): string {
  const whole = Math.floor(scaledValue / 10000);
  const fraction = scaledValue % 10000;
  return `${whole}.${String(fraction).padStart(4, '0')}`;
}

function requiredDevelopmentMode() {
  if (process.env.NODE_ENV !== 'development') throw new Error('Demo seeder can run only when NODE_ENV=development');
  if (process.env.SMART_STOCK_SEED_DEMO !== 'true') throw new Error('Set SMART_STOCK_SEED_DEMO=true to opt into development sample data');
}

const roles = [
  ['SUPER_ADMIN', 'Super administrator'], ['ADMIN', 'Administrator'], ['WAREHOUSE_MANAGER', 'Warehouse manager'],
  ['STOCK_STAFF', 'Stock staff'], ['AUDITOR', 'Auditor'], ['VIEWER', 'Viewer'],
] as const;

const permissionSpecs = [
  ['dashboard', 'read'], ['products', 'read'], ['products', 'create'], ['products', 'update'], ['products', 'deactivate'],
  ['categories', 'read'], ['categories', 'create'], ['categories', 'update'], ['categories', 'deactivate'],
  ['brands', 'read'], ['brands', 'create'], ['brands', 'update'], ['brands', 'deactivate'],
  ['suppliers', 'read'], ['suppliers', 'create'], ['suppliers', 'update'], ['suppliers', 'deactivate'],
  ['units', 'read'], ['units', 'create'], ['units', 'update'], ['units', 'deactivate'],
  ['warehouses', 'read'], ['warehouses', 'create'], ['warehouses', 'update'], ['warehouses', 'deactivate'],
  ['inventory', 'read'],
  ['stock-in', 'read'], ['stock-in', 'create'], ['stock-in', 'submit'], ['stock-in', 'approve'], ['stock-in', 'reject'], ['stock-in', 'cancel'],
  ['stock-out', 'read'], ['stock-out', 'create'], ['stock-out', 'submit'], ['stock-out', 'approve'], ['stock-out', 'reject'], ['stock-out', 'cancel'],
  ['transfers', 'read'], ['transfers', 'create'], ['transfers', 'submit'], ['transfers', 'approve'], ['transfers', 'reject'], ['transfers', 'dispatch'], ['transfers', 'receive'], ['transfers', 'cancel'],
  ['counts', 'read'], ['counts', 'create'], ['counts', 'submit'], ['counts', 'approve'], ['counts', 'reject'], ['counts', 'cancel'], ['users', 'manage'],
  ['roles', 'manage'], ['reports', 'read'], ['audit', 'read'], ['warehouses', 'manage'], ['settings', 'manage'],
  ['orders', 'read'], ['orders', 'manage'], ['payment-accounts', 'read'], ['payment-accounts', 'manage'],
] as const;

const categoryNames = ['Notebook', 'Processors', 'Memory', 'Mainboards', 'Storage', 'Graphics', 'Monitors', 'Keyboards', 'Mice', 'Accessories'];
const brandNames = ['Aster', 'Blue Peak', 'CoreCraft', 'DeltaWorks', 'Everline', 'Futura', 'Glacier', 'Helix', 'Ionix', 'Juniper'];
const supplierNames = ['Northstar Supply', 'Metro Components', 'Evergreen Trading', 'Brightline Wholesale', 'Summit Distribution'];
const units = [['EA', 'Each', 'ea', 0], ['BOX', 'Box', 'box', 0], ['PACK', 'Pack', 'pack', 0], ['SET', 'Set', 'set', 0], ['KG', 'Kilogram', 'kg', 3]] as const;
const productNames = ['Notebook', 'CPU', 'RAM', 'Mainboard', 'SSD', 'Graphics Card', 'Monitor', 'Keyboard', 'Mouse', 'Accessories'];

export async function up(queryInterface: QueryInterface) {
  requiredDevelopmentMode();
  const stamp = timestamps();

  await insertIgnore(queryInterface, 'roles', roles.map(([code, name]) => ({ code, name, description: `Development role: ${name}`, is_system: true, ...stamp })));
  const roleRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM roles WHERE code IN (\'SUPER_ADMIN\', \'ADMIN\', \'WAREHOUSE_MANAGER\', \'STOCK_STAFF\', \'AUDITOR\', \'VIEWER\')');
  const roleIds = new Map(roleRows.map((row) => [String(row.code), String(row.id)]));

  await insertIgnore(queryInterface, 'permissions', permissionSpecs.map(([module, action]) => ({ code: `${module}.${action}`, module, action, description: `${action} ${module}`, ...stamp })));
  const permissionRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM permissions');
  const permissionIds = new Map(permissionRows.map((row) => [String(row.code), String(row.id)]));
  const transferStaffGrants = ['transfers.read', 'transfers.create', 'transfers.submit'];
  const transferManagerGrants = ['transfers.read', 'transfers.approve', 'transfers.reject', 'transfers.dispatch', 'transfers.receive', 'transfers.cancel'];
  const countStaffGrants = ['counts.read', 'counts.create', 'counts.submit'];
  const countManagerGrants = ['counts.read', 'counts.approve', 'counts.reject', 'counts.cancel'];
  const roleGrantCodes: Record<string, string[]> = {
    SUPER_ADMIN: permissionSpecs.map(([module, action]) => `${module}.${action}`),
    ADMIN: ['dashboard.read', 'products.read', 'products.create', 'products.update', 'products.deactivate', 'categories.read', 'categories.create', 'categories.update', 'categories.deactivate', 'brands.read', 'brands.create', 'brands.update', 'brands.deactivate', 'suppliers.read', 'suppliers.create', 'suppliers.update', 'suppliers.deactivate', 'units.read', 'units.create', 'units.update', 'units.deactivate', 'warehouses.read', 'warehouses.create', 'warehouses.update', 'warehouses.deactivate', 'inventory.read', 'stock-in.read', 'stock-in.create', 'stock-in.submit', 'stock-in.approve', 'stock-in.reject', 'stock-in.cancel', 'stock-out.read', 'stock-out.create', 'stock-out.submit', 'stock-out.approve', 'stock-out.reject', 'stock-out.cancel', ...transferStaffGrants, ...transferManagerGrants.filter((code) => code !== 'transfers.read'), ...countStaffGrants, ...countManagerGrants.filter((code) => code !== 'counts.read'), 'users.manage', 'roles.manage', 'reports.read', 'audit.read', 'warehouses.manage', 'orders.read', 'orders.manage', 'payment-accounts.read', 'payment-accounts.manage'],
    WAREHOUSE_MANAGER: ['dashboard.read', 'products.read', 'categories.read', 'brands.read', 'suppliers.read', 'units.read', 'warehouses.read', 'inventory.read', 'stock-in.read', 'stock-in.approve', 'stock-in.reject', 'stock-in.cancel', 'stock-out.read', 'stock-out.approve', 'stock-out.reject', 'stock-out.cancel', ...transferManagerGrants, ...countManagerGrants, 'reports.read'],
    STOCK_STAFF: ['dashboard.read', 'products.read', 'categories.read', 'brands.read', 'suppliers.read', 'units.read', 'warehouses.read', 'inventory.read', 'stock-in.read', 'stock-in.create', 'stock-in.submit', 'stock-out.read', 'stock-out.create', 'stock-out.submit', ...transferStaffGrants, ...countStaffGrants, 'reports.read'],
    AUDITOR: ['dashboard.read', 'products.read', 'categories.read', 'brands.read', 'suppliers.read', 'units.read', 'warehouses.read', 'inventory.read', 'stock-in.read', 'stock-out.read', 'transfers.read', 'counts.read', 'reports.read', 'audit.read'],
    VIEWER: ['dashboard.read', 'products.read', 'categories.read', 'brands.read', 'suppliers.read', 'units.read', 'warehouses.read', 'inventory.read', 'stock-in.read', 'stock-out.read', 'transfers.read', 'counts.read', 'reports.read'],
  };
  await removeLegacyDocumentGrants(queryInterface);
  await replaceDemoModuleGrants(queryInterface, ['transfers', 'counts']);
  await insertIgnore(queryInterface, 'role_permissions', Object.entries(roleGrantCodes).flatMap(([roleCode, codes]) => codes.flatMap((code) => {
    const roleId = roleIds.get(roleCode);
    const permissionId = permissionIds.get(code);
    return roleId && permissionId ? [{ role_id: roleId, permission_id: permissionId, granted_at: now() }] : [];
  })));

  await insertIgnore(queryInterface, 'units', units.map(([code, name, abbreviation, decimalPlaces]) => ({ code, name, abbreviation, decimal_places: decimalPlaces, status: 'ACTIVE', ...stamp })));
  await insertIgnore(queryInterface, 'categories', categoryNames.map((name, index) => ({ code: `CAT-${String(index + 1).padStart(3, '0')}`, name, status: 'ACTIVE', ...stamp })));
  await insertIgnore(queryInterface, 'brands', brandNames.map((name, index) => ({ code: `BR-${String(index + 1).padStart(3, '0')}`, name, status: 'ACTIVE', ...stamp })));
  await insertIgnore(queryInterface, 'suppliers', supplierNames.map((companyName, index) => ({ code: `SUP-${String(index + 1).padStart(3, '0')}`, company_name: companyName, contact_person: `Contact ${index + 1}`, email: `supplier${index + 1}@smart-stock.local`, status: 'ACTIVE', ...stamp })));
  await insertIgnore(queryInterface, 'warehouses', [1, 2, 3].map((n) => ({ code: `WH${String(n).padStart(3, '0')}`, name: `Demo warehouse ${n}`, address: `Development location ${n}`, status: 'ACTIVE', ...stamp })));

  const unitRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM units');
  const categoryRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM categories');
  const brandRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM brands');
  const supplierRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM suppliers');
  const warehouseRows = await selectRows<IdRow>(queryInterface, 'SELECT id, code FROM warehouses WHERE code IN (\'WH001\', \'WH002\', \'WH003\')');
  const byCode = (rows: IdRow[]) => new Map(rows.map((row) => [String(row.code), String(row.id)]));
  const unitIds = byCode(unitRows);
  const categoryIds = byCode(categoryRows);
  const brandIds = byCode(brandRows);
  const supplierIds = byCode(supplierRows);
  const warehouseIds = byCode(warehouseRows);

  await insertIgnore(queryInterface, 'warehouse_locations', [...warehouseIds.values()].map((warehouseId) => ({ warehouse_id: warehouseId, code: 'MAIN', zone: 'A', rack: '01', shelf: '01', bin: '01', status: 'ACTIVE', ...stamp })));
  const locationRows = await selectRows<IdRow & { warehouse_id: string | number }>(queryInterface, 'SELECT id, warehouse_id FROM warehouse_locations WHERE code = \'MAIN\'');
  const locationByWarehouse = new Map(locationRows.map((row) => [String(row.warehouse_id), String(row.id)]));

  const demoPassword = process.env.SMART_STOCK_DEMO_PASSWORD;
  if (demoPassword !== undefined && demoPassword.length < 12) throw new Error('SMART_STOCK_DEMO_PASSWORD must be at least 12 characters when set');
  const demoUsers = roles.map(([roleCode, roleName]) => ({ roleCode, roleName, email: `${roleCode.toLowerCase()}@smart-stock.local` }));
  const userRows = await Promise.all(demoUsers.map(async (user) => ({
    name: user.roleName,
    email: user.email,
    password_hash: await bcrypt.hash(demoPassword ?? randomBytes(32).toString('base64url'), 12),
    status: demoPassword ? 'ACTIVE' : 'INACTIVE',
    password_changed_at: demoPassword ? now() : null,
    ...stamp,
  })));
  await insertIgnore(queryInterface, 'users', userRows);
  const seededUsers = await selectRows<IdRow>(queryInterface, 'SELECT id, email FROM users WHERE email LIKE \'%@smart-stock.local\'');
  const userIds = new Map(seededUsers.map((row) => [String(row.email), String(row.id)]));
  const superAdminId = userIds.get('super_admin@smart-stock.local');
  if (!superAdminId) throw new Error('Could not resolve the seeded development administrator');
  await insertIgnore(queryInterface, 'user_roles', demoUsers.flatMap((user) => {
    const userId = userIds.get(user.email);
    const roleId = roleIds.get(user.roleCode);
    return userId && roleId ? [{ user_id: userId, role_id: roleId, assigned_by: superAdminId, assigned_at: now() }] : [];
  }));
  const warehouseAccess: Record<string, string[]> = {
    SUPER_ADMIN: ['WH001', 'WH002', 'WH003'], ADMIN: ['WH001', 'WH002', 'WH003'], WAREHOUSE_MANAGER: ['WH001', 'WH002'],
    STOCK_STAFF: ['WH001'], AUDITOR: ['WH001', 'WH002', 'WH003'], VIEWER: ['WH001', 'WH002', 'WH003'],
  };
  await insertIgnore(queryInterface, 'user_warehouses', Object.entries(warehouseAccess).flatMap(([roleCode, warehouseCodes]) => {
    const userId = userIds.get(`${roleCode.toLowerCase()}@smart-stock.local`);
    return userId ? warehouseCodes.flatMap((warehouseCode) => {
      const warehouseId = warehouseIds.get(warehouseCode);
      return warehouseId ? [{ user_id: userId, warehouse_id: warehouseId, granted_by: superAdminId, granted_at: now() }] : [];
    }) : [];
  }));

  const mainWarehouseId = warehouseIds.get('WH001');
  const mainLocationId = mainWarehouseId ? locationByWarehouse.get(mainWarehouseId) : undefined;
  const eachUnitId = unitIds.get('EA');
  if (!mainWarehouseId || !mainLocationId || !eachUnitId || categoryIds.size < 10 || brandIds.size < 10 || supplierIds.size < 5) {
    throw new Error('Development reference data is incomplete; refusing to seed products and ledger rows');
  }

  const products = Array.from({ length: 50 }, (_, index) => {
    const n = index + 1;
    const categoryCode = `CAT-${String(((index % 10) + 1)).padStart(3, '0')}`;
    const brandCode = `BR-${String(((index % 10) + 1)).padStart(3, '0')}`;
    const trackingType = n % 10 === 0 ? 'SERIAL' : n % 5 === 0 ? 'LOT' : 'NORMAL';
    const cost = 250 + n * 37;
    return {
      sku: `DEMO-${String(n).padStart(4, '0')}`, barcode: `200${String(n).padStart(10, '0')}`,
      name: `${productNames[index % productNames.length]} Model ${String(n).padStart(2, '0')}`,
      description: `Development sample item ${String(n).padStart(2, '0')}`,
      category_id: categoryIds.get(categoryCode), brand_id: brandIds.get(brandCode), unit_id: eachUnitId,
      cost_price: decimal4(cost * 10000), selling_price: decimal4(cost * 12500), minimum_stock: '2.0000', maximum_stock: '100.0000', reorder_point: '5.0000',
      tracking_type: trackingType, status: 'ACTIVE', ...timestamps(),
    };
  });
  await insertIgnore(queryInterface, 'products', products);
  const productRows = await selectRows<IdRow>(queryInterface, 'SELECT id, sku FROM products WHERE sku LIKE \'DEMO-%\' ORDER BY sku');
  const productIds = new Map(productRows.map((row) => [String(row.sku), String(row.id)]));
  if (productIds.size < 50) throw new Error('Could not resolve all 50 demo products');
  await insertIgnore(queryInterface, 'product_suppliers', [...productIds.entries()].map(([sku, productId], index) => ({
    product_id: productId,
    supplier_id: supplierIds.get(`SUP-${String((index % 5) + 1).padStart(3, '0')}`),
    supplier_sku: `V-${sku}`,
    unit_cost: decimal4((250 + (index + 1) * 37) * 10000),
    lead_time_days: 3 + (index % 8),
    is_preferred: true,
    ...timestamps(),
  })));

  const tracking = new Map<string, string>();
  const serialIds = new Map<string, string>();
  const lotRows: Row[] = [];
  const serialRows: Row[] = [];
  for (let index = 0; index < 50; index += 1) {
    const sku = `DEMO-${String(index + 1).padStart(4, '0')}`;
    const type = index + 1;
    if (type % 10 === 0) {
      tracking.set(sku, 'SERIAL');
      for (const suffix of ['01', '02']) serialRows.push({
        product_id: productIds.get(sku), serial_number: `${sku}-S${suffix}`, warehouse_id: mainWarehouseId, location_id: mainLocationId,
        status: 'IN_STOCK', received_at: now(), ...timestamps(),
      });
    } else if (type % 5 === 0) {
      tracking.set(sku, 'LOT');
      lotRows.push({
        product_id: productIds.get(sku), lot_number: `${sku}-L2026A`, manufacture_date: '2026-01-01', expiration_date: '2028-12-31',
        supplier_id: supplierIds.get(`SUP-${String((index % 5) + 1).padStart(3, '0')}`), status: 'ACTIVE', remark: 'Development sample lot', ...timestamps(),
      });
    } else tracking.set(sku, 'NORMAL');
  }
  await insertIgnore(queryInterface, 'inventory_lots', lotRows);
  await insertIgnore(queryInterface, 'inventory_serials', serialRows);
  const inventoryLotRows = await selectRows<IdRow>(queryInterface, 'SELECT id, product_id, lot_number FROM inventory_lots WHERE lot_number LIKE \'DEMO-%\'');
  const serialInventoryRows = await selectRows<IdRow & { product_id: string | number }>(queryInterface, 'SELECT id, product_id, serial_number FROM inventory_serials WHERE serial_number LIKE \'DEMO-%\'');
  const lotIdByProduct = new Map(inventoryLotRows.map((row) => [String(row.product_id), String(row.id)]));
  for (const row of serialInventoryRows) serialIds.set(String(row.serial_number), String(row.id));

  const demoSupplierId = supplierIds.get('SUP-001');
  await insertIgnore(queryInterface, 'stock_documents', ['DEMO-OPENING-2026', 'DEMO-RECEIPT-2026'].map((documentNumber, index) => ({
    document_number: documentNumber, document_type: index === 0 ? 'OPENING' : 'STOCK_IN', status: 'APPROVED', warehouse_id: mainWarehouseId,
    supplier_id: index === 0 ? null : demoSupplierId, reference_number: index === 0 ? null : 'DEMO-PO-001', transaction_date: now(),
    remark: 'Development-only sample opening balance and receipt', attachment_keys: null, created_by: superAdminId, approved_by: superAdminId, approved_at: now(), version: 0, ...timestamps(),
  })));
  const documentRows = await selectRows<IdRow>(queryInterface, 'SELECT id, document_number FROM stock_documents WHERE document_number IN (\'DEMO-OPENING-2026\', \'DEMO-RECEIPT-2026\')');
  const documentIds = new Map(documentRows.map((row) => [String(row.document_number), String(row.id)]));

  const itemRowsByDocument = new Map<string, Row[]>();
  for (const documentNumber of ['DEMO-OPENING-2026', 'DEMO-RECEIPT-2026']) {
    const documentId = documentIds.get(documentNumber);
    if (!documentId) throw new Error(`Could not resolve demo document ${documentNumber}`);
    const isOpening = documentNumber === 'DEMO-OPENING-2026';
    const rows: Row[] = [];
    for (let index = 0; index < 50; index += 1) {
      const sku = `DEMO-${String(index + 1).padStart(4, '0')}`;
      const productId = productIds.get(sku);
      const productTracking = tracking.get(sku);
      if (!productId || !productTracking) throw new Error(`Missing demo product metadata for ${sku}`);
      const serialNumber = `${sku}-S${isOpening ? '01' : '02'}`;
      rows.push({
        document_id: documentId, line_number: index + 1, product_id: productId, location_id: mainLocationId,
        lot_id: productTracking === 'LOT' ? lotIdByProduct.get(productId) : null,
        serial_id: productTracking === 'SERIAL' ? serialIds.get(serialNumber) : null,
        quantity: productTracking === 'SERIAL' ? '1.0000' : isOpening ? '10.0000' : '2.0000',
        unit_cost: (250 + (index + 1) * 37).toFixed(4), remark: 'Development sample line', ...timestamps(),
      });
    }
    itemRowsByDocument.set(documentNumber, rows);
    await insertIgnore(queryInterface, 'stock_document_items', rows);
  }

  const resolvedItemRows = await selectRows<IdRow & { document_id: string | number; product_id: string | number; serial_id: string | number | null; lot_id: string | number | null }>(
    queryInterface,
    'SELECT id, document_id, line_number, product_id, serial_id, lot_id FROM stock_document_items WHERE document_id IN (?, ?) ORDER BY document_id, line_number',
    [documentIds.get('DEMO-OPENING-2026'), documentIds.get('DEMO-RECEIPT-2026')],
  );
  const docsById = new Map(documentRows.map((row) => [String(row.id), String(row.document_number)]));
  const movements: Row[] = [];
  const balances = new Map<string, Row>();
  for (const item of resolvedItemRows) {
    const documentNumber = docsById.get(String(item.document_id));
    const lineNumber = Number(item.line_number);
    if (!documentNumber || !Number.isInteger(lineNumber)) continue;
    const isOpening = documentNumber === 'DEMO-OPENING-2026';
    const sku = `DEMO-${String(lineNumber).padStart(4, '0')}`;
    const productIndex = lineNumber;
    const isSerial = tracking.get(sku) === 'SERIAL';
    const quantity = isSerial ? '1.0000' : isOpening ? '10.0000' : '2.0000';
    const before = isSerial ? '0.0000' : isOpening ? '0.0000' : '10.0000';
    const after = isSerial ? '1.0000' : isOpening ? '10.0000' : '12.0000';
    const cost = decimal4((250 + productIndex * 37) * 10000);
    const documentId = String(item.document_id);
    const source = documentNumber === 'DEMO-OPENING-2026' ? 'OPENING' : 'STOCK_IN';
    movements.push({
      movement_key: `${documentNumber}:${String(lineNumber).padStart(3, '0')}`,
      movement_type: source,
      product_id: String(item.product_id), warehouse_id: mainWarehouseId, location_id: mainLocationId,
      lot_id: item.lot_id ? String(item.lot_id) : null, serial_id: item.serial_id ? String(item.serial_id) : null,
      stock_document_id: documentId, stock_document_item_id: String(item.id), stock_transfer_id: null, stock_transfer_item_id: null, stock_count_id: null, stock_count_item_id: null,
      quantity, balance_before: before, balance_after: after, unit_cost: cost, average_cost_after: cost, created_by: superAdminId,
      transaction_date: now(), remark: 'Development-only sample ledger entry', created_at: now(),
    });
    const dimension = `${String(item.product_id)}:${String(item.lot_id ?? 0)}:${String(item.serial_id ?? 0)}`;
    const current = balances.get(dimension);
    balances.set(dimension, {
      product_id: String(item.product_id), warehouse_id: mainWarehouseId, location_id: mainLocationId,
      lot_id: item.lot_id ? String(item.lot_id) : null, serial_id: item.serial_id ? String(item.serial_id) : null,
      quantity_on_hand: after, quantity_reserved: '0.0000', quantity_in_transit: '0.0000', average_unit_cost: cost, version: current ? 2 : 1, ...timestamps(),
    });
  }
  await insertIgnore(queryInterface, 'stock_movements', movements);
  await insertIgnore(queryInterface, 'inventory_balances', [...balances.values()]);

  await insertIgnore(queryInterface, 'system_settings', [
    { setting_key: 'inventory.costing_method', value: JSON.stringify('MOVING_WEIGHTED_AVERAGE'), is_encrypted: false, description: 'Default inventory valuation method', updated_by: superAdminId, ...timestamps() },
    { setting_key: 'inventory.allow_negative_stock', value: JSON.stringify(false), is_encrypted: false, description: 'Negative stock is blocked', updated_by: superAdminId, ...timestamps() },
    { setting_key: 'notifications.expiry_warning_days', value: JSON.stringify(30), is_encrypted: false, description: 'Days before expiry to warn', updated_by: superAdminId, ...timestamps() },
  ]);
  await insertIgnore(queryInterface, 'document_sequences', ['OPENING', 'STOCK_IN', 'STOCK_OUT', 'TRANSFER', 'COUNT'].map((documentType) => ({
    document_type: documentType, scope_key: 'GLOBAL', period_key: String(new Date().getUTCFullYear()), prefix: documentType, next_value: 1, padding: 6, ...timestamps(),
  })));
}

// Seed rows are retained deliberately; deleting them can break the demo ledger history.
export async function down() {
  return;
}

export default { up, down };
