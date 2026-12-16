import { createHash } from 'node:crypto';
import { col, literal, Op, QueryTypes, UniqueConstraintError, where as sqlWhere } from 'sequelize';
import type { Transaction } from 'sequelize';
import { HttpError } from '../middlewares/http-error.js';

type Access = NonNullable<Express.Request['auth']>;
type Kind = 'stock-in' | 'stock-out';
export type DataModels = typeof import('../models/index.js');
export type InventoryResult = { status: number; body: unknown };
type InputLine = Record<string, unknown> & { productId: string; variantId?: string | null; quantity: string; unitCost?: string; locationId?: string | null; lotId?: string | null; serialIds?: string[]; serialNumbers?: string[]; lot?: { lotNumber: string; manufacturedOn?: string | null; expiresOn?: string | null } };

const modelLoader = () => import('../models/index.js');
const text = (value: unknown): string => String(value ?? '');
const bangkokDate = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function scaled(value: unknown): bigint {
  const [whole = '0', fraction = ''] = text(value).split('.');
  return BigInt(whole) * 10_000n + BigInt((fraction + '0000').slice(0, 4));
}

function decimal(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 10_000n}.${(absolute % 10_000n).toString().padStart(4, '0')}`;
}

function valueOf(row: { get: (key: string) => unknown }, key: string): string { return text(row.get(key)); }

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable((value as Record<string, unknown>)[key])]));
  return value;
}

function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

function requireKey(key: string | undefined): string {
  if (!key || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid Idempotency-Key header is required');
  return key;
}

function assertWarehouse(access: Access, warehouseId: string): void {
  if (!access.isSystemAdmin && !access.warehouseIds.includes(warehouseId)) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
}

function documentDto(row: { toJSON: () => unknown }): Record<string, unknown> {
  const data = row.toJSON() as Record<string, unknown>;
  const items = Array.isArray(data.items) ? data.items.map((item) => {
    const line = item as Record<string, unknown>;
    const product = line.product && typeof line.product === 'object' ? line.product as Record<string, unknown> : undefined;
    const variant = line.variant && typeof line.variant === 'object' ? line.variant as Record<string, unknown> : undefined;
    const serialInputs = Array.isArray(line.serialInputs) ? line.serialInputs as Array<Record<string, unknown>> : [];
    const serial = line.serial && typeof line.serial === 'object' ? line.serial as Record<string, unknown> : undefined;
    const serialNumbers = [...serialInputs.map((input) => text(input.serialNumber)), ...(serial?.serialNumber ? [text(serial.serialNumber)] : [])];
    return { ...line, sku: variant?.sku ?? product?.sku ?? line.sku ?? null, productName: product?.name ?? line.productName ?? null, variantColor: variant?.color ?? null, variantSize: variant?.size ?? null, serials: serialNumbers.map((serialNumber) => ({ serialNumber })), serialInputs: undefined };
  }) : data.items;
  const warehouse = data.warehouse && typeof data.warehouse === 'object' ? data.warehouse as Record<string, unknown> : undefined;
  const supplier = data.supplier && typeof data.supplier === 'object' ? data.supplier as Record<string, unknown> : undefined;
  return { ...data, items, lines: items, warehouseName: warehouse?.name ?? null, supplierName: supplier?.companyName ?? null, documentNo: data.documentNumber };
}

export async function appendAudit(models: DataModels, tx: Transaction, actorId: string, action: string, entityType: string, entityId: string, requestId: string): Promise<void> {
  await models.AuditLog.create({ actorUserId: actorId, action, entityType, entityId, requestId }, { transaction: tx });
}

export async function runIdempotent(
  scope: string, actorId: string, keyHeader: string | undefined, input: unknown,
  task: (models: DataModels, tx: Transaction) => Promise<InventoryResult>,
): Promise<InventoryResult> {
  const key = requireKey(keyHeader);
  const models = await modelLoader();
  const db = models.StockDocument.sequelize!;
  const hash = requestHash(input);

  const replayOrConflict = async (): Promise<InventoryResult | undefined> => {
    const existing = await models.IdempotencyKey.findOne({ where: { actorUserId: actorId, scope, idempotencyKey: key } });
    if (!existing || new Date(valueOf(existing, 'expiresAt')).getTime() <= Date.now()) return undefined;
    if (valueOf(existing, 'requestHash') !== hash) throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key was already used with a different request');
    if (valueOf(existing, 'status') !== 'COMPLETED') throw new HttpError(409, 'REQUEST_IN_PROGRESS', 'A request with this idempotency key is still processing');
    return { status: Number(existing.get('responseCode')), body: existing.get('responseBody') };
  };

  const replay = await replayOrConflict();
  if (replay) return replay;
  try {
    return await db.transaction(async (tx) => {
      const existing = await models.IdempotencyKey.findOne({ where: { actorUserId: actorId, scope, idempotencyKey: key }, transaction: tx, lock: tx.LOCK.UPDATE });
      if (existing && new Date(valueOf(existing, 'expiresAt')).getTime() > Date.now()) {
        if (valueOf(existing, 'requestHash') !== hash) throw new HttpError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key was already used with a different request');
        if (valueOf(existing, 'status') === 'COMPLETED') return { status: Number(existing.get('responseCode')), body: existing.get('responseBody') };
        throw new HttpError(409, 'REQUEST_IN_PROGRESS', 'A request with this idempotency key is still processing');
      }
      const expiration = new Date(Date.now() + 24 * 60 * 60 * 1000);
      if (existing) {
        await existing.update({ requestHash: hash, status: 'PROCESSING', responseCode: null, responseBody: null, completedAt: null, expiresAt: expiration }, { transaction: tx });
      }
      const idempotency = existing ?? await models.IdempotencyKey.create({ actorUserId: actorId, scope, idempotencyKey: key, requestHash: hash, status: 'PROCESSING', expiresAt: expiration }, { transaction: tx });
      const result = await task(models, tx);
      await idempotency.update({ status: 'COMPLETED', responseCode: result.status, responseBody: result.body, completedAt: new Date() }, { transaction: tx });
      return result;
    });
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error;
    const winner = await replayOrConflict();
    if (winner) return winner;
    throw new HttpError(409, 'INVENTORY_CONFLICT', 'A unique inventory record conflicts with this request');
  }
}

export async function nextDocumentNo(models: DataModels, tx: Transaction, type: string, prefix: string, now: Date): Promise<string> {
  const periodKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replaceAll('-', '');
  const scopeKey = 'GLOBAL';
  let sequence = await models.DocumentSequence.findOne({ where: { documentType: type, scopeKey, periodKey }, transaction: tx, lock: tx.LOCK.UPDATE });
  if (!sequence) {
    try {
      sequence = await models.DocumentSequence.create({ documentType: type, scopeKey, periodKey, prefix, nextValue: '2', padding: 4 }, { transaction: tx });
      return `${prefix}-${periodKey}-${'1'.padStart(4, '0')}`;
    } catch (error) {
      if (!(error instanceof UniqueConstraintError)) throw error;
      sequence = await models.DocumentSequence.findOne({ where: { documentType: type, scopeKey, periodKey }, transaction: tx, lock: tx.LOCK.UPDATE });
      if (!sequence) throw error;
    }
  }
  const next = BigInt(valueOf(sequence, 'nextValue'));
  await sequence.update({ nextValue: String(next + 1n) }, { transaction: tx });
  return `${text(sequence.get('prefix') || prefix)}-${periodKey}-${next.toString().padStart(4, '0')}`;
}

function checkVersion(document: { get: (key: string) => unknown }, expected: number): void {
  const current = Number(document.get('version'));
  if (current !== expected) throw new HttpError(409, 'VERSION_CONFLICT', 'The document changed; reload it and try again', { currentVersion: current });
}

async function findDocument(models: DataModels, tx: Transaction, kind: Kind, id: string, access: Access, lock = false) {
  const row = await models.StockDocument.findByPk(id, {
    transaction: tx,
    ...(lock ? { lock: tx.LOCK.UPDATE } : {}),
    include: [
      { model: models.StockDocumentItem, as: 'items', include: [{ model: models.Product, as: 'product' }, { model: models.ProductVariant, as: 'variant' }, { model: models.InventoryLot, as: 'lot' }, { model: models.InventorySerial, as: 'serial' }, { model: models.StockDocumentItemSerialInput, as: 'serialInputs' }] },
      { model: models.Warehouse, as: 'warehouse' }, { model: models.Supplier, as: 'supplier' },
      { model: models.User, as: 'creator', attributes: ['id', 'name'] }, { model: models.User, as: 'approver', attributes: ['id', 'name'] },
    ],
  });
  const allowedTypes = kind === 'stock-in' ? ['STOCK_IN', 'RETURN_IN', 'OPENING'] : ['STOCK_OUT', 'RETURN_OUT'];
  if (!row || !allowedTypes.includes(valueOf(row, 'documentType'))) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
  assertWarehouse(access, valueOf(row, 'warehouseId'));
  return row;
}

function decimalQtyAsInteger(value: string): bigint {
  const qty = scaled(value);
  if (qty <= 0n) throw new HttpError(422, 'INVALID_QUANTITY', 'Quantity must be greater than zero');
  return qty;
}

async function persistItems(models: DataModels, tx: Transaction, document: { get: (key: string) => unknown }, kind: Kind, inputItems: InputLine[], supplierId: unknown): Promise<void> {
  const warehouseId = valueOf(document, 'warehouseId');
  let lineNumber = 1;
  for (const line of inputItems) {
    const product = await models.Product.findByPk(line.productId, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!product || valueOf(product, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_PRODUCT', 'An item references an unavailable product');
    const variant = line.variantId
      ? await models.ProductVariant.findOne({ where: { id: line.variantId, productId: line.productId, status: 'ACTIVE' }, transaction: tx, lock: tx.LOCK.UPDATE })
      : await models.ProductVariant.findOne({ where: { productId: line.productId, color: null, size: null, status: 'ACTIVE' }, transaction: tx, lock: tx.LOCK.UPDATE });
    if (!variant) throw new HttpError(422, 'INVALID_VARIANT', 'เลือกตัวเลือกสินค้าที่ถูกต้อง');
    const variantId = valueOf(variant, 'id');
    const tracking = valueOf(product, 'trackingType');
    const quantity = decimalQtyAsInteger(line.quantity);
    const serialIds = line.serialIds ?? [];
    const serialNumbers = line.serialNumbers ?? [];
    if (kind === 'stock-in') {
      if (tracking === 'NORMAL' && (line.lot || serialNumbers.length)) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Normal products cannot specify lot or serial data');
      if (tracking === 'LOT' && !line.lot) throw new HttpError(422, 'LOT_REQUIRED', 'Lot-tracked products require lot details');
      if (tracking === 'SERIAL' && (quantity % 10_000n !== 0n || BigInt(serialNumbers.length) !== quantity / 10_000n)) throw new HttpError(422, 'SERIAL_QUANTITY_MISMATCH', 'Provide exactly one serial number for each unit');
      if (tracking !== 'SERIAL' && serialNumbers.length) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Only serial-tracked products may specify serial numbers');
    } else {
      if (tracking === 'NORMAL' && (line.lotId || serialIds.length)) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Normal products cannot specify lot or serial data');
      if (tracking === 'LOT' && serialIds.length) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Lot-tracked products cannot specify serial numbers');
      if (tracking === 'SERIAL' && (quantity % 10_000n !== 0n || BigInt(serialIds.length) !== quantity / 10_000n)) throw new HttpError(422, 'SERIAL_QUANTITY_MISMATCH', 'Select exactly one serial for each unit');
      if (tracking !== 'SERIAL' && serialIds.length) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Only serial-tracked products may specify serial numbers');
    }
    if (line.locationId) {
      const location = await models.WarehouseLocation.findOne({ where: { id: line.locationId, warehouseId, status: 'ACTIVE' }, transaction: tx });
      if (!location) throw new HttpError(422, 'INVALID_LOCATION', 'A document item location must be active in its warehouse');
    }
    let lotId: string | null = line.lotId ?? null;
    if (kind === 'stock-in' && line.lot) {
      const [lot] = await models.InventoryLot.findOrCreate({
        where: { productId: line.productId, lotNumber: line.lot.lotNumber },
        defaults: { productId: line.productId, lotNumber: line.lot.lotNumber, manufactureDate: line.lot.manufacturedOn ?? null, expirationDate: line.lot.expiresOn ?? null, supplierId: supplierId ?? null },
        transaction: tx,
      });
      lotId = valueOf(lot, 'id');
    }
    if (kind === 'stock-out' && lotId) {
      const lot = await models.InventoryLot.findByPk(lotId, { transaction: tx });
      if (!lot || valueOf(lot, 'productId') !== line.productId) throw new HttpError(422, 'INVALID_LOT', 'Lot does not belong to the selected product');
    }
    if (kind === 'stock-out' && tracking === 'SERIAL') {
      for (const serialId of serialIds) {
        const serial = await models.InventorySerial.findByPk(serialId, { transaction: tx });
        if (!serial || valueOf(serial, 'productId') !== line.productId || valueOf(serial, 'warehouseId') !== warehouseId || valueOf(serial, 'status') !== 'IN_STOCK') throw new HttpError(422, 'SERIAL_UNAVAILABLE', 'A selected serial is not available in this warehouse');
        if (line.locationId && valueOf(serial, 'locationId') !== line.locationId) throw new HttpError(422, 'SERIAL_LOCATION_MISMATCH', 'The selected serial is not stored in the specified location');
        await models.StockDocumentItem.create({ documentId: document.get('id'), lineNumber: lineNumber++, productId: line.productId, variantId, locationId: line.locationId ?? serial.get('locationId') ?? null, serialId, quantity: '1.0000', unitCost: '0.0000', remark: line.remark ?? null }, { transaction: tx });
      }
    } else {
      const item = await models.StockDocumentItem.create({ documentId: document.get('id'), lineNumber: lineNumber++, productId: line.productId, variantId, locationId: line.locationId ?? null, lotId, quantity: line.quantity, unitCost: line.unitCost ?? '0.0000', remark: line.remark ?? null }, { transaction: tx });
      if (kind === 'stock-in' && tracking === 'SERIAL') {
        const distinct = new Set(serialNumbers.map((serial) => serial.trim()));
        if (distinct.size !== serialNumbers.length) throw new HttpError(409, 'SERIAL_DUPLICATE', 'Serial numbers must be unique within a document line');
        await models.StockDocumentItemSerialInput.bulkCreate(serialNumbers.map((serialNumber) => ({ stockDocumentItemId: item.get('id'), serialNumber: serialNumber.trim() })), { transaction: tx });
      }
    }
  }
}

async function createDocument(kind: Kind, input: Record<string, unknown>, access: Access, idempotencyKey: string | undefined, requestId: string): Promise<InventoryResult> {
  const warehouseId = text(input.warehouseId);
  assertWarehouse(access, warehouseId);
  const scope = `POST:/api/v1/${kind}`;
  return runIdempotent(scope, access.userId, idempotencyKey, input, async (models, tx) => {
    const reason = text(input.reason);
    const documentType = kind === 'stock-in'
      ? ['OPENING', 'OPENING_BALANCE'].includes(reason) ? 'OPENING' : ['CUSTOMER_RETURN', 'RETURN'].includes(reason) ? 'RETURN_IN' : 'STOCK_IN'
      : reason === 'RETURN_TO_SUPPLIER' ? 'RETURN_OUT' : 'STOCK_OUT';
    const date = input.transactionAt ? new Date(text(input.transactionAt)) : new Date();
    const docNo = await nextDocumentNo(models, tx, documentType, kind === 'stock-in' ? 'IN' : 'OUT', date);
    const document = await models.StockDocument.create({
      documentNumber: docNo, documentType, status: 'DRAFT', warehouseId,
      supplierId: input.supplierId ?? null, referenceNumber: input.referenceNo ?? null,
      transactionDate: date, recipient: input.recipient ?? null, reason: input.reason,
      remark: input.remark ?? null, createdBy: access.userId, version: 1,
    }, { transaction: tx });

    const warehouse = await models.Warehouse.findByPk(warehouseId, { transaction: tx });
    if (!warehouse || valueOf(warehouse, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_WAREHOUSE', 'Select an active warehouse');
    if (input.supplierId) {
      const supplier = await models.Supplier.findByPk(text(input.supplierId), { transaction: tx });
      if (!supplier || valueOf(supplier, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_SUPPLIER', 'Select an active supplier');
    }

    await persistItems(models, tx, document, kind, input.items as InputLine[], input.supplierId);
    await appendAudit(models, tx, access.userId, `${kind.toUpperCase().replace('-', '_')}_CREATED`, 'stock_documents', valueOf(document, 'id'), requestId);
    const saved = await findDocument(models, tx, kind, valueOf(document, 'id'), access);
    return { status: 201, body: { data: documentDto(saved) } };
  });
}

async function patchDocument(kind: Kind, id: string, body: Record<string, unknown>, access: Access, requestId: string): Promise<InventoryResult> {
  const models = await modelLoader();
  return models.StockDocument.sequelize!.transaction(async (tx) => {
    const document = await findDocument(models, tx, kind, id, access, true);
    checkVersion(document, Number(body.version));
    if (!['DRAFT', 'REJECTED'].includes(valueOf(document, 'status'))) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected documents can be edited');

    const warehouseId = body.warehouseId === undefined ? valueOf(document, 'warehouseId') : text(body.warehouseId);
    assertWarehouse(access, warehouseId);
    if (body.warehouseId !== undefined) {
      const warehouse = await models.Warehouse.findByPk(warehouseId, { transaction: tx, lock: tx.LOCK.UPDATE });
      if (!warehouse || valueOf(warehouse, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_WAREHOUSE', 'Select an active warehouse');
    }
    const supplierId = body.supplierId === undefined ? document.get('supplierId') : body.supplierId;
    const reason = body.reason === undefined ? valueOf(document, 'reason') : text(body.reason);
    if (kind === 'stock-in' && reason === 'SUPPLIER_RECEIPT' && !supplierId) throw new HttpError(422, 'SUPPLIER_REQUIRED', 'Supplier is required for supplier receipts');
    if (supplierId) {
      const supplier = await models.Supplier.findByPk(text(supplierId), { transaction: tx });
      if (!supplier || valueOf(supplier, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_SUPPLIER', 'Select an active supplier');
    }
    const nextType = kind === 'stock-in'
      ? ['OPENING', 'OPENING_BALANCE'].includes(reason) ? 'OPENING' : ['CUSTOMER_RETURN', 'RETURN'].includes(reason) ? 'RETURN_IN' : 'STOCK_IN'
      : reason === 'RETURN_TO_SUPPLIER' ? 'RETURN_OUT' : 'STOCK_OUT';

    if (body.items !== undefined) {
      const oldItems = await models.StockDocumentItem.findAll({ where: { documentId: id }, attributes: ['id'], transaction: tx, lock: tx.LOCK.UPDATE });
      const oldIds = oldItems.map((item) => text(item.get('id')));
      if (oldIds.length) await models.StockDocumentItemSerialInput.destroy({ where: { stockDocumentItemId: { [Op.in]: oldIds } }, transaction: tx });
      await models.StockDocumentItem.destroy({ where: { documentId: id }, transaction: tx });
    }
    await document.update({
      warehouseId, supplierId: supplierId ?? null, documentType: nextType, reason,
      ...(body.referenceNo !== undefined ? { referenceNumber: body.referenceNo } : {}),
      ...(body.transactionAt !== undefined ? { transactionDate: new Date(text(body.transactionAt)) } : {}),
      ...(body.recipient !== undefined ? { recipient: body.recipient } : {}),
      ...(body.remark !== undefined ? { remark: body.remark } : {}),
      version: Number(document.get('version')) + 1,
    }, { transaction: tx });
    if (body.items !== undefined) await persistItems(models, tx, document, kind, body.items as InputLine[], supplierId);
    await appendAudit(models, tx, access.userId, `${kind.toUpperCase().replace('-', '_')}_UPDATED`, 'stock_documents', id, requestId);
    const saved = await findDocument(models, tx, kind, id, access);
    return { status: 200, body: { data: documentDto(saved) } };
  });
}

async function listDocuments(kind: Kind, query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 20);
  const where: Record<PropertyKey, unknown> = { documentType: kind === 'stock-in' ? { [Op.in]: ['STOCK_IN', 'RETURN_IN', 'OPENING'] } : { [Op.in]: ['STOCK_OUT', 'RETURN_OUT'] } };
  if (query.warehouseId) { assertWarehouse(access, text(query.warehouseId)); where.warehouseId = text(query.warehouseId); }
  else if (!access.isSystemAdmin) where.warehouseId = { [Op.in]: access.warehouseIds };
  if (query.status) where.status = query.status;
  if (query.from || query.to) where.transactionDate = { ...(query.from ? { [Op.gte]: new Date(text(query.from)) } : {}), ...(query.to ? { [Op.lte]: new Date(text(query.to)) } : {}) };
  const { rows, count } = await models.StockDocument.findAndCountAll({ where, limit: pageSize, offset: (page - 1) * pageSize, order: [['transactionDate', 'DESC'], ['id', 'DESC']], distinct: true, include: [{ model: models.StockDocumentItem, as: 'items' }, { model: models.Warehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }, { model: models.Supplier, as: 'supplier', attributes: ['id', 'companyName'], required: false }] });
  return { status: 200, body: { data: rows.map(documentDto), meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}

async function getDocument(kind: Kind, id: string, access: Access): Promise<InventoryResult> {
  const models = await modelLoader();
  return models.StockDocument.sequelize!.transaction(async (tx) => {
    const row = await findDocument(models, tx, kind, id, access);
    return { status: 200, body: { data: documentDto(row) } };
  });
}

async function currentBalance(models: DataModels, tx: Transaction, dimension: { productId: string; variantId: string; warehouseId: string; locationId?: string | null; lotId?: string | null; serialId?: string | null }) {
  const where = { productId: dimension.productId, variantId: dimension.variantId, warehouseId: dimension.warehouseId, locationId: dimension.locationId ?? null, lotId: dimension.lotId ?? null, serialId: dimension.serialId ?? null };
  await models.InventoryBalance.findOrCreate({ where, defaults: { ...where, quantityOnHand: '0.0000', quantityReserved: '0.0000', quantityInTransit: '0.0000', averageUnitCost: '0.0000', version: 0 }, transaction: tx });
  const row = await models.InventoryBalance.findOne({ where, transaction: tx, lock: tx.LOCK.UPDATE });
  if (!row) throw new HttpError(500, 'BALANCE_LOCK_FAILED', 'Inventory balance could not be locked');
  return row;
}

async function postInbound(models: DataModels, tx: Transaction, document: { get: (key: string) => unknown }, actorId: string, requestId: string): Promise<void> {
  const documentId = valueOf(document, 'id');
  const items = await models.StockDocumentItem.findAll({ where: { documentId }, transaction: tx, lock: tx.LOCK.UPDATE, order: [['lineNumber', 'ASC']] });
  for (const item of items) {
    const productId = valueOf(item, 'productId');
    const product = await models.Product.findByPk(productId, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!product) throw new HttpError(422, 'INVALID_PRODUCT', 'A document item references a missing product');
    const documentType = valueOf(document, 'documentType');
    const movementType = documentType === 'OPENING' ? 'OPENING' : documentType === 'RETURN_IN' ? 'RETURN_IN' : 'STOCK_IN';
    const inputRows = valueOf(product, 'trackingType') === 'SERIAL'
      ? await models.StockDocumentItemSerialInput.findAll({ where: { stockDocumentItemId: valueOf(item, 'id') }, transaction: tx, order: [['id', 'ASC']] })
      : [];
    const incoming: Array<{ quantity: string; serialId: string | null }> = [];
    if (valueOf(product, 'trackingType') === 'SERIAL') {
      if (BigInt(inputRows.length) !== scaled(valueOf(item, 'quantity')) / 10_000n) throw new HttpError(422, 'SERIAL_QUANTITY_MISMATCH', 'Serial input count does not match item quantity');
      for (const serialInput of inputRows) {
        const [serial, created] = await models.InventorySerial.findOrCreate({
          where: { productId, serialNumber: valueOf(serialInput, 'serialNumber') },
          defaults: { productId, serialNumber: valueOf(serialInput, 'serialNumber'), lotId: item.get('lotId') ?? null, warehouseId: document.get('warehouseId'), locationId: item.get('locationId') ?? null, status: 'IN_STOCK', receivedAt: new Date() },
          transaction: tx,
        });
        if (!created) throw new HttpError(409, 'SERIAL_ALREADY_EXISTS', 'A serial number has already been received or used');
        incoming.push({ quantity: '1.0000', serialId: valueOf(serial, 'id') });
      }
    } else incoming.push({ quantity: valueOf(item, 'quantity'), serialId: null });

    for (let index = 0; index < incoming.length; index += 1) {
      const portion = incoming[index]!;
      const variantId = item.get('variantId') ? text(item.get('variantId')) : text((await models.ProductVariant.findOne({ where: { productId, color: null, size: null }, transaction: tx }))?.get('id'));
      if (!variantId) throw new HttpError(422, 'INVALID_VARIANT', 'ไม่พบ Variant เริ่มต้นของสินค้า');
      const balance = await currentBalance(models, tx, { productId, variantId, warehouseId: valueOf(document, 'warehouseId'), locationId: item.get('locationId') as string | null, lotId: item.get('lotId') as string | null, serialId: portion.serialId });
      const before = scaled(balance.get('quantityOnHand'));
      const quantity = scaled(portion.quantity);
      const oldCost = scaled(balance.get('averageUnitCost'));
      const unitCost = scaled(item.get('unitCost'));
      const after = before + quantity;
      const newCost = before === 0n ? unitCost : (before * oldCost + quantity * unitCost + after / 2n) / after;
      await balance.update({ quantityOnHand: decimal(after), averageUnitCost: decimal(newCost), version: Number(balance.get('version')) + 1 }, { transaction: tx });
      await models.StockMovement.create({
        movementKey: `document:${documentId}:item:${valueOf(item, 'id')}:in:${index}:${portion.serialId ?? 'aggregate'}`,
        movementType, productId, variantId, warehouseId: document.get('warehouseId'), locationId: item.get('locationId') ?? null,
        lotId: item.get('lotId') ?? null, serialId: portion.serialId, stockDocumentId: documentId, stockDocumentItemId: item.get('id'),
        quantity: decimal(quantity), balanceBefore: decimal(before), balanceAfter: decimal(after), unitCost: decimal(unitCost), averageCostAfter: decimal(newCost),
        createdBy: actorId, transactionDate: document.get('transactionDate'), remark: item.get('remark') ?? null,
      }, { transaction: tx });
    }
  }
  await appendAudit(models, tx, actorId, 'INVENTORY_POSTED', 'stock_documents', documentId, requestId);
}

async function postOutbound(models: DataModels, tx: Transaction, document: { get: (key: string) => unknown }, actorId: string, requestId: string): Promise<void> {
  const documentId = valueOf(document, 'id');
  const items = await models.StockDocumentItem.findAll({ where: { documentId }, transaction: tx, lock: tx.LOCK.UPDATE, order: [['lineNumber', 'ASC']] });
  const warehouseId = valueOf(document, 'warehouseId');
  const movementType = valueOf(document, 'documentType') === 'RETURN_OUT' ? 'RETURN_OUT' : 'STOCK_OUT';
  const reason = valueOf(document, 'reason');
  for (const item of items) {
    const productId = valueOf(item, 'productId');
    const product = await models.Product.findByPk(productId, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!product) throw new HttpError(422, 'INVALID_PRODUCT', 'A document item references a missing product');
    const tracking = valueOf(product, 'trackingType');
    const required = scaled(valueOf(item, 'quantity'));
    const variantId = item.get('variantId') ? text(item.get('variantId')) : text((await models.ProductVariant.findOne({ where: { productId, color: null, size: null }, transaction: tx }))?.get('id'));
    if (!variantId) throw new HttpError(422, 'INVALID_VARIANT', 'ไม่พบ Variant เริ่มต้นของสินค้า');
    const where: Record<PropertyKey, unknown> = { productId, variantId, warehouseId, quantityOnHand: { [Op.gt]: '0' } };
    if (item.get('locationId')) where.locationId = item.get('locationId');
    if (tracking === 'SERIAL') where.serialId = item.get('serialId');
    if (tracking === 'LOT' && item.get('lotId')) where.lotId = item.get('lotId');
    const balances = await models.InventoryBalance.findAll({
      where, transaction: tx, lock: tx.LOCK.UPDATE,
      include: tracking === 'LOT' ? [{ model: models.InventoryLot, as: 'lot', required: false }] : [],
      order: tracking === 'LOT' ? [[literal('CASE WHEN `lot`.`expiration_date` IS NULL THEN 1 ELSE 0 END'), 'ASC'], [{ model: models.InventoryLot, as: 'lot' }, 'expirationDate', 'ASC'], ['id', 'ASC']] : [['id', 'ASC']],
    });
    let remaining = required;
    for (const balance of balances) {
      if (remaining <= 0n) break;
      if (tracking === 'LOT') {
        const lotId = balance.get('lotId');
        const lot = lotId ? await models.InventoryLot.findByPk(text(lotId), { transaction: tx }) : null;
        if (!lot || valueOf(lot, 'status') !== 'ACTIVE') continue;
        const expiry = lot.get('expirationDate');
        if (expiry && text(expiry) < bangkokDate()) continue;
      }
      const available = scaled(balance.get('quantityOnHand')) - scaled(balance.get('quantityReserved'));
      const take = available < remaining ? available : remaining;
      if (take <= 0n) continue;
      const before = scaled(balance.get('quantityOnHand'));
      const after = before - take;
      const unitCost = scaled(balance.get('averageUnitCost'));
      await balance.update({ quantityOnHand: decimal(after), version: Number(balance.get('version')) + 1 }, { transaction: tx });
      const serialId = balance.get('serialId') ? text(balance.get('serialId')) : null;
      await models.StockMovement.create({
        movementKey: `document:${documentId}:item:${valueOf(item, 'id')}:out:${valueOf(balance, 'id')}`,
        movementType, productId, variantId, warehouseId, locationId: balance.get('locationId') ?? null, lotId: balance.get('lotId') ?? null, serialId,
        stockDocumentId: documentId, stockDocumentItemId: item.get('id'), quantity: decimal(take), balanceBefore: decimal(before), balanceAfter: decimal(after),
        unitCost: decimal(unitCost), averageCostAfter: decimal(unitCost), createdBy: actorId, transactionDate: document.get('transactionDate'), remark: item.get('remark') ?? null,
      }, { transaction: tx });
      if (serialId) {
        const serial = await models.InventorySerial.findByPk(serialId, { transaction: tx, lock: tx.LOCK.UPDATE });
        if (!serial || valueOf(serial, 'status') !== 'IN_STOCK') throw new HttpError(422, 'SERIAL_UNAVAILABLE', 'A selected serial is no longer available');
        const nextStatus = reason === 'DAMAGED' ? 'DAMAGED' : reason === 'LOST' ? 'LOST' : reason === 'RETURN_TO_SUPPLIER' ? 'RETIRED' : 'SOLD';
        await serial.update({ status: nextStatus, warehouseId: null, locationId: null }, { transaction: tx });
      }
      remaining -= take;
    }
    if (remaining > 0n) throw new HttpError(422, 'INSUFFICIENT_STOCK', 'Available quantity is lower than requested quantity', { productId, requested: valueOf(item, 'quantity'), shortfall: decimal(remaining) });
  }
  await appendAudit(models, tx, actorId, 'INVENTORY_POSTED', 'stock_documents', documentId, requestId);
}

async function command(kind: Kind, id: string, action: 'submit' | 'approve' | 'reject' | 'cancel', body: Record<string, unknown>, access: Access, key: string | undefined, requestId: string): Promise<InventoryResult> {
  return runIdempotent(`POST:/api/v1/${kind}/:id/${action}`, access.userId, key, { id, ...body }, async (models, tx) => {
    const document = await findDocument(models, tx, kind, id, access, true);
    checkVersion(document, Number(body.version));
    const status = valueOf(document, 'status');
    const now = new Date();
    if (action === 'submit') {
      if (!['DRAFT', 'REJECTED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected documents can be submitted');
      await document.update({ status: 'PENDING_APPROVAL', submittedAt: now, rejectionReason: null, version: Number(document.get('version')) + 1 }, { transaction: tx });
    } else if (action === 'approve') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending documents can be approved');
      if (kind === 'stock-in') await postInbound(models, tx, document, access.userId, requestId);
      else await postOutbound(models, tx, document, access.userId, requestId);
      await document.update({ status: 'APPROVED', approvedBy: access.userId, approvedAt: now, version: Number(document.get('version')) + 1 }, { transaction: tx });
    } else if (action === 'reject') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending documents can be rejected');
      await document.update({ status: 'REJECTED', rejectedBy: access.userId, rejectedAt: now, rejectionReason: body.reason, version: Number(document.get('version')) + 1 }, { transaction: tx });
    } else {
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Posted or cancelled documents cannot be cancelled');
      await document.update({ status: 'CANCELLED', reason: body.reason, version: Number(document.get('version')) + 1 }, { transaction: tx });
    }
    await appendAudit(models, tx, access.userId, `${kind.toUpperCase().replace('-', '_')}_${action.toUpperCase()}`, 'stock_documents', id, requestId);
    const saved = await findDocument(models, tx, kind, id, access);
    return { status: 200, body: { data: documentDto(saved) } };
  });
}

async function readBalances(query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader();
  const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20);
  const where: Record<PropertyKey, unknown> = {};
  if (query.warehouseId) { assertWarehouse(access, text(query.warehouseId)); where.warehouseId = text(query.warehouseId); }
  else if (!access.isSystemAdmin) where.warehouseId = { [Op.in]: access.warehouseIds };
  for (const key of ['productId', 'locationId', 'lotId', 'serialId'] as const) if (query[key]) where[key] = query[key];
  const include: Array<Record<string, unknown>> = [{ model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'categoryId', 'reorderPoint'] }, { model: models.Warehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }];
  if (query.categoryId) { include[0] = { ...include[0], where: { categoryId: query.categoryId } }; }
  if (query.lowStock) where[Op.and] = [sqlWhere(col('quantity_on_hand'), query.lowStock === 'true' ? Op.lte : Op.gt, col('product.reorder_point'))];
  const { rows, count } = await models.InventoryBalance.findAndCountAll({ where, include, limit: pageSize, offset: (page - 1) * pageSize, order: [['productId', 'ASC'], ['warehouseId', 'ASC'], ['id', 'ASC']] });
  const data = rows.map((row) => {
    const raw = row.toJSON() as Record<string, unknown>;
    const onHand = scaled(raw.quantityOnHand); const reserved = scaled(raw.quantityReserved); const averageCost = scaled(raw.averageUnitCost);
    return { ...raw, onHand: decimal(onHand), reserved: decimal(reserved), available: decimal(onHand - reserved), averageUnitCost: decimal(averageCost), inventoryValue: decimal((onHand * averageCost + 5_000n) / 10_000n) };
  });
  return { status: 200, body: { data, meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}

async function readMovements(query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader(); const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20);
  const where: Record<PropertyKey, unknown> = {};
  if (query.warehouseId) { assertWarehouse(access, text(query.warehouseId)); where.warehouseId = text(query.warehouseId); }
  else if (!access.isSystemAdmin) where.warehouseId = { [Op.in]: access.warehouseIds };
  for (const key of ['productId', 'lotId', 'serialId', 'movementType'] as const) if (query[key]) where[key] = query[key];
  if (query.from || query.to) where.transactionDate = { ...(query.from ? { [Op.gte]: new Date(text(query.from)) } : {}), ...(query.to ? { [Op.lte]: new Date(text(query.to)) } : {}) };
  const { rows, count } = await models.StockMovement.findAndCountAll({ where, limit: pageSize, offset: (page - 1) * pageSize, order: [['transactionDate', 'DESC'], ['id', 'DESC'],], include: [{ model: models.Product, as: 'product', attributes: ['id', 'sku', 'name'] }, { model: models.Warehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }] });
  return { status: 200, body: { data: rows, meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}

async function readReconciliation(query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader();
  const warehouses = query.warehouseId ? [text(query.warehouseId)] : access.isSystemAdmin ? undefined : access.warehouseIds;
  if (query.warehouseId) assertWarehouse(access, text(query.warehouseId));
  if (warehouses?.length === 0) return { status: 200, body: { data: [], meta: { checkedAt: new Date().toISOString(), isConsistent: true } } };
  const warehouseClause = warehouses ? ` AND warehouse_id IN (:warehouseIds)` : '';
  const productClause = query.productId ? ' AND product_id = :productId' : '';
  const bindings: Record<string, unknown> = { ...(warehouses ? { warehouseIds: warehouses } : {}), ...(query.productId ? { productId: text(query.productId) } : {}) };
  const directions = `CASE WHEN movement_type IN ('OPENING','STOCK_IN','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN') THEN quantity WHEN movement_type IN ('STOCK_OUT','RETURN_OUT','TRANSFER_OUT','ADJUSTMENT_OUT') THEN -quantity ELSE 0 END`;
  const ledger = await models.StockMovement.sequelize!.query<{ productId: string; warehouseId: string; locationId: string | null; lotId: string | null; serialId: string | null; quantity: string }>(
    `SELECT product_id AS productId, warehouse_id AS warehouseId, location_id AS locationId, lot_id AS lotId, serial_id AS serialId, CAST(SUM(${directions}) AS CHAR) AS quantity FROM stock_movements WHERE 1=1${warehouseClause}${productClause} GROUP BY product_id, warehouse_id, location_id, lot_id, serial_id`,
    { replacements: bindings, type: QueryTypes.SELECT },
  );
  const balances = await models.InventoryBalance.findAll({ where: { ...(warehouses ? { warehouseId: { [Op.in]: warehouses } } : {}), ...(query.productId ? { productId: text(query.productId) } : {}) }, raw: true }) as unknown as Array<Record<string, unknown>>;
  const key = (row: Record<string, unknown>) => [row.productId, row.warehouseId, row.locationId ?? '', row.lotId ?? '', row.serialId ?? ''].join(':');
  const balanceMap = new Map(balances.map((row) => [key(row), scaled(row.quantityOnHand)]));
  const ledgerMap = new Map(ledger.map((row) => [key(row as unknown as Record<string, unknown>), scaled(row.quantity)]));
  const keys = new Set([...balanceMap.keys(), ...ledgerMap.keys()]);
  const differences = [...keys].map((dimension) => {
    const [productId, warehouseId, locationId, lotId, serialId] = dimension.split(':');
    const ledgerQuantity = ledgerMap.get(dimension) ?? 0n; const balanceQuantity = balanceMap.get(dimension) ?? 0n;
    return { productId, warehouseId, locationId: locationId || null, lotId: lotId || null, serialId: serialId || null, ledgerQuantity: decimal(ledgerQuantity), balanceQuantity: decimal(balanceQuantity), delta: decimal(balanceQuantity - ledgerQuantity) };
  }).filter((row) => row.delta !== '0.0000');
  return { status: 200, body: { data: differences, meta: { checkedAt: new Date().toISOString(), isConsistent: differences.length === 0 } } };
}

export const inventoryService = {
  createDocument, patchDocument, listDocuments, getDocument, command,
  readBalances, readMovements, readReconciliation,
};

