import { Op, col, where } from 'sequelize';
import { HttpError } from '../middlewares/http-error.js';

type Access = NonNullable<Express.Request['auth']>;
type Query = Record<string, unknown>;
type Row = Record<string, unknown>;
const loadModels = async () => (await import('../models/index.js')).models;
const scaled = (value: unknown): bigint => {
  const [whole = '0', fraction = ''] = String(value ?? '0').split('.');
  return BigInt(whole) * 10_000n + BigInt((fraction + '0000').slice(0, 4));
};
const decimal = (value: bigint): string => `${value < 0n ? '-' : ''}${(value < 0n ? -value : value) / 10_000n}.${((value < 0n ? -value : value) % 10_000n).toString().padStart(4, '0')}`;
const stringValue = (value: unknown) => String(value ?? '');
export function scopedInventoryLotIds(
  balanceRows: Array<{ lotId?: unknown; productId?: unknown }>,
  allowedProductIds?: ReadonlySet<string>,
  requestedProductId?: string,
): string[] {
  return [...new Set(balanceRows
    .filter((row) => row.lotId != null)
    .filter((row) => !allowedProductIds || allowedProductIds.has(stringValue(row.productId)))
    .filter((row) => !requestedProductId || stringValue(row.productId) === requestedProductId)
    .map((row) => stringValue(row.lotId)))];
}
function assertWarehouse(access: Access, id: string): void {
  if (!access.isSystemAdmin && !access.warehouseIds.includes(id)) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
}
function accessibleWarehouseWhere(query: Query, access: Access): Record<PropertyKey, unknown> {
  if (query.warehouseId) {
    const id = stringValue(query.warehouseId); assertWarehouse(access, id); return { warehouseId: id };
  }
  return access.isSystemAdmin ? {} : { warehouseId: { [Op.in]: access.warehouseIds } };
}
function bangkokDateKey(value: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}
function defaultBangkokRange(): { from: Date; to: Date } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '01';
  const midnightUtc = Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day'))) - 7 * 60 * 60 * 1000;
  return { from: new Date(midnightUtc), to: new Date(midnightUtc + 24 * 60 * 60 * 1000) };
}
function reportRange(query: Query): Record<string, unknown> {
  if (!query.from && !query.to) return {};
  return { transactionDate: { ...(query.from ? { [Op.gte]: new Date(stringValue(query.from)) } : {}), ...(query.to ? { [Op.lte]: new Date(stringValue(query.to)) } : {}) } };
}
export const notificationCreatedAtColumn = 'created_at' as const;

async function dashboard(query: Query, access: Access, series = false) {
  const models = (await import('../models/index.js')).models;
  const range = query.from || query.to ? {
    from: query.from ? new Date(stringValue(query.from)) : new Date(0),
    to: query.to ? new Date(stringValue(query.to)) : new Date(),
  } : defaultBangkokRange();
  const warehouseWhere = accessibleWarehouseWhere(query, access);
  const productWhere = query.categoryId ? { categoryId: stringValue(query.categoryId) } : undefined;
  const balanceRows = await models.InventoryBalance.findAll({
    where: warehouseWhere,
    include: [{ model: models.Product, as: 'product', attributes: ['id', 'reorderPoint', 'categoryId'], ...(productWhere ? { where: productWhere, required: true } : {}) }, { model: models.Warehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }],
  });
  const movementWhere: Record<PropertyKey, unknown> = { ...warehouseWhere, transactionDate: { [Op.gte]: range.from, ...(query.to ? { [Op.lte]: range.to } : { [Op.lt]: range.to }) } };
  const movementRows = await models.StockMovement.findAll({ where: movementWhere, include: productWhere ? [{ model: models.Product, as: 'product', attributes: ['categoryId'], where: productWhere, required: true }] : undefined, order: [['transactionDate', 'ASC']] });
  const movements = movementRows.map((row) => row.toJSON() as Row);
  const incoming = new Set(['OPENING', 'STOCK_IN', 'RETURN_IN', 'TRANSFER_IN', 'ADJUSTMENT_IN']);
  const outgoing = new Set(['STOCK_OUT', 'RETURN_OUT', 'TRANSFER_OUT', 'ADJUSTMENT_OUT']);
  let totalOnHand = 0n; let totalReserved = 0n; let inventoryValue = 0n;
  const productTotals = new Map<string, { onHand: bigint; reorderPoint: bigint }>();
  const warehouses = new Map<string, { warehouseId: string; code: string; name: string; onHand: bigint; value: bigint }>();
  for (const record of balanceRows) {
    const row = record.toJSON() as Row; const product = row.product as Row; const warehouse = row.warehouse as Row;
    const onHand = scaled(row.quantityOnHand); const reserved = scaled(row.quantityReserved); const average = scaled(row.averageUnitCost);
    const value = (onHand * average + 5_000n) / 10_000n;
    totalOnHand += onHand; totalReserved += reserved; inventoryValue += value;
    const productId = stringValue(row.productId); const productTotal = productTotals.get(productId) ?? { onHand: 0n, reorderPoint: scaled(product.reorderPoint) };
    productTotal.onHand += onHand; productTotals.set(productId, productTotal);
    const warehouseId = stringValue(row.warehouseId); const entry = warehouses.get(warehouseId) ?? { warehouseId, code: stringValue(warehouse.code), name: stringValue(warehouse.name), onHand: 0n, value: 0n };
    entry.onHand += onHand; entry.value += value; warehouses.set(warehouseId, entry);
  }
  const outOfStockProducts = [...productTotals.values()].filter((item) => item.onHand <= 0n).length;
  const lowStockProducts = [...productTotals.values()].filter((item) => item.onHand > 0n && item.onHand <= item.reorderPoint).length;
  let stockIn = 0n; let stockOut = 0n; const byPeriod = new Map<string, { period: string; stockIn: bigint; stockOut: bigint; movements: number }>();
  for (const row of movements) {
    const type = stringValue(row.movementType); const qty = scaled(row.quantity);
    if (incoming.has(type)) stockIn += qty; else if (outgoing.has(type)) stockOut += qty;
    const date = row.transactionDate instanceof Date ? row.transactionDate : new Date(stringValue(row.transactionDate));
    const day = bangkokDateKey(date); const period = query.groupBy === 'month' ? day.slice(0, 7) : day;
    const item = byPeriod.get(period) ?? { period, stockIn: 0n, stockOut: 0n, movements: 0 };
    if (incoming.has(type)) item.stockIn += qty; else if (outgoing.has(type)) item.stockOut += qty;
    item.movements += 1; byPeriod.set(period, item);
  }
  if (series) return { data: [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period)).map((item) => ({ period: item.period, stockIn: decimal(item.stockIn), stockOut: decimal(item.stockOut), movementCount: item.movements })) };
  return { data: {
    from: range.from.toISOString(), to: range.to.toISOString(),
    totals: { onHand: decimal(totalOnHand), reserved: decimal(totalReserved), available: decimal(totalOnHand - totalReserved), inventoryValue: decimal(inventoryValue), lowStockProducts, outOfStockProducts },
    movementSummary: { stockIn: decimal(stockIn), stockOut: decimal(stockOut), movementCount: movements.length },
    warehouses: [...warehouses.values()].map((item) => ({ warehouseId: item.warehouseId, code: item.code, name: item.name, onHand: decimal(item.onHand), inventoryValue: decimal(item.value) })),
  } };
}

const reportSpecs = {
  'stock-balance': 'InventoryBalance', 'stock-movement': 'StockMovement', 'stock-in': 'StockDocument', 'stock-out': 'StockDocument',
  'stock-transfer': 'StockTransfer', 'stock-adjustment': 'StockDocument', 'low-stock': 'InventoryBalance', 'out-of-stock': 'InventoryBalance',
  'inventory-valuation': 'InventoryBalance', 'inventory-aging': 'InventoryLot', 'expired-products': 'InventoryLot', serials: 'InventorySerial', suppliers: 'Supplier',
} as const;
type ReportName = keyof typeof reportSpecs;
const reportTypes: Record<ReportName, Record<string, unknown>> = {
  'stock-balance': {}, 'stock-movement': {}, 'stock-in': { documentType: 'STOCK_IN' }, 'stock-out': { documentType: 'STOCK_OUT' },
  'stock-transfer': {}, 'stock-adjustment': { documentType: 'ADJUSTMENT' }, 'low-stock': {}, 'out-of-stock': {}, 'inventory-valuation': {},
  'inventory-aging': {}, 'expired-products': {}, serials: {}, suppliers: {},
};

async function report(name: ReportName, query: Query, access: Access) {
  const models = await loadModels();
  const spec = reportSpecs[name]; const model = models[spec];
  const whereClause: Record<PropertyKey, unknown> = { ...accessibleWarehouseWhere(query, access), ...reportTypes[name] };
  if (spec === 'StockTransfer') {
    delete whereClause.warehouseId;
    if (query.warehouseId) {
      const warehouseId = stringValue(query.warehouseId); whereClause[Op.or] = [{ sourceWarehouseId: warehouseId }, { destinationWarehouseId: warehouseId }];
    } else if (!access.isSystemAdmin) whereClause[Op.or] = [{ sourceWarehouseId: { [Op.in]: access.warehouseIds } }, { destinationWarehouseId: { [Op.in]: access.warehouseIds } }];
  }
  if (spec === 'StockMovement' || spec === 'StockDocument') Object.assign(whereClause, reportRange(query));
  if (spec === 'StockTransfer' && (query.from || query.to)) whereClause.transferDate = { ...(query.from ? { [Op.gte]: new Date(stringValue(query.from)) } : {}), ...(query.to ? { [Op.lte]: new Date(stringValue(query.to)) } : {}) };
  let categoryProductIds: string[] | undefined;
  if (query.categoryId && (spec === 'InventoryLot' || 'productId' in model.rawAttributes)) {
    const products = await models.Product.findAll({ attributes: ['id'], where: { categoryId: stringValue(query.categoryId) }, raw: true });
    categoryProductIds = products.map((row) => String((row as unknown as Row).id));
  }
  if (spec === 'InventoryLot') {
    const balanceWhere: Record<PropertyKey, unknown> = accessibleWarehouseWhere(query, access);
    if (query.productId) balanceWhere.productId = stringValue(query.productId);
    else if (categoryProductIds) balanceWhere.productId = { [Op.in]: categoryProductIds };
    const scopedBalances = await models.InventoryBalance.findAll({ attributes: ['lotId', 'productId'], where: balanceWhere, raw: true });
    const productIds = categoryProductIds ? new Set(categoryProductIds) : undefined;
    whereClause.id = { [Op.in]: scopedInventoryLotIds(
      scopedBalances.map((row) => row as unknown as Row), productIds,
      query.productId ? stringValue(query.productId) : undefined,
    ) };
    delete whereClause.warehouseId;
    delete whereClause.productId;
  }
  if (spec === 'InventoryLot' && name === 'expired-products') whereClause.expirationDate = { [Op.lt]: new Date().toISOString().slice(0, 10) };
  if (spec === 'InventorySerial' && query.warehouseId) whereClause.warehouseId = stringValue(query.warehouseId);
  if (spec === 'Supplier' && !access.isSystemAdmin) throw new HttpError(403, 'PERMISSION_DENIED', 'Supplier report requires an administrator account');
  if (query.productId && 'productId' in model.rawAttributes) whereClause.productId = stringValue(query.productId);
  if (query.supplierId && 'supplierId' in model.rawAttributes) whereClause.supplierId = stringValue(query.supplierId);
  if ((query.categoryId || query.productId) && !('productId' in model.rawAttributes) && (spec === 'StockDocument' || spec === 'StockTransfer')) {
    const itemModel = spec === 'StockDocument' ? models.StockDocumentItem : models.StockTransferItem;
    const lineWhere: Record<PropertyKey, unknown> = query.productId ? { productId: stringValue(query.productId) } : {};
    if (query.categoryId) {
      const products = await models.Product.findAll({ attributes: ['id'], where: { categoryId: stringValue(query.categoryId) }, raw: true });
      lineWhere.productId = { [Op.in]: products.map((row) => String((row as unknown as Row).id)) };
    }
    const lineRows = await itemModel.findAll({ attributes: [spec === 'StockDocument' ? 'documentId' : 'transferId'], where: lineWhere, raw: true });
    const key = spec === 'StockDocument' ? 'documentId' : 'transferId';
    whereClause.id = { [Op.in]: lineRows.map((row) => String((row as unknown as Row)[key])) };
  } else if (query.categoryId && spec !== 'InventoryLot' && 'productId' in model.rawAttributes) {
    whereClause.productId = { [Op.in]: categoryProductIds ?? [] };
  }
  if (name === 'low-stock' || name === 'out-of-stock') whereClause[Op.and] = name === 'low-stock' ? [where(col('quantity_on_hand'), Op.lte, col('product.reorder_point')), where(col('quantity_on_hand'), Op.gt, 0)] : [where(col('quantity_on_hand'), Op.lte, 0)];
  const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20);
  const result = await model.findAndCountAll({ where: whereClause, ...(name === 'low-stock' || name === 'out-of-stock' || name === 'inventory-valuation' ? { include: [{ model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'reorderPoint', 'categoryId'] }, { model: models.Warehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }] } : {}), limit: query.format ? undefined : pageSize, offset: query.format ? undefined : (page - 1) * pageSize, order: [['id', 'DESC']] });
  const data = result.rows.map((row) => row.toJSON() as Row).map((row) => name === 'inventory-valuation' && 'quantityOnHand' in row ? { ...row, inventoryValue: decimal((scaled(row.quantityOnHand) * scaled(row.averageUnitCost) + 5_000n) / 10_000n) } : row);
  if (query.format) {
    if (query.format !== 'csv') throw new HttpError(501, 'EXPORT_FORMAT_UNAVAILABLE', 'Only CSV export is currently available');
    const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
    const escape = (value: unknown) => `"${String(value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value).replaceAll('"', '""')}"`;
    return { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"` }, body: [columns.map(escape).join(','), ...data.map((row) => columns.map((column) => escape(row[column])).join(','))].join('\r\n') };
  }
  return { status: 200, body: { data, meta: { page, pageSize, totalItems: result.count, totalPages: Math.ceil(result.count / pageSize) } } };
}

async function notifications(query: Query, access: Access) {
  const models = await loadModels();
  const whereClause: Record<PropertyKey, unknown> = { userId: access.userId };
  if (query.read === 'true') whereClause.readAt = { [Op.ne]: null }; else if (query.read === 'false') whereClause.readAt = null;
  if (query.severity) whereClause.level = query.severity;
  const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20);
  const { rows, count } = await models.Notification.findAndCountAll({ where: whereClause, limit: pageSize, offset: (page - 1) * pageSize, order: [[col(notificationCreatedAtColumn), 'DESC'], ['id', 'DESC']] });
  return { status: 200, body: { data: rows, meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}
async function markNotificationRead(id: string, access: Access) {
  const models = await loadModels();
  const row = await models.Notification.findOne({ where: { id, userId: access.userId } });
  if (!row) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
  if (!row.get('readAt')) await row.update({ readAt: new Date() });
  return { status: 200, body: { data: row } };
}
async function markAllNotificationsRead(access: Access) {
  const models = await loadModels();
  const [updated] = await models.Notification.update({ readAt: new Date() }, { where: { userId: access.userId, readAt: null } });
  return { status: 200, body: { data: { updated } } };
}

export const phase5Service = { dashboard, report, notifications, markNotificationRead, markAllNotificationsRead };
