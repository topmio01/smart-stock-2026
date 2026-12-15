import { literal, Op } from 'sequelize';
import type { Transaction } from 'sequelize';
import { HttpError } from '../middlewares/http-error.js';
import { appendAudit, type DataModels, type InventoryResult, nextDocumentNo, runIdempotent } from './inventory.service.js';

type Access = NonNullable<Express.Request['auth']>;
type Models = DataModels;
type TransferAction = 'submit' | 'approve' | 'reject' | 'dispatch' | 'receive' | 'cancel';
type CountAction = 'submit' | 'approve' | 'reject' | 'cancel';
type RecordData = { get: (key: string) => unknown; update: (values: Record<string, unknown>, options?: unknown) => Promise<unknown>; toJSON: () => unknown };
type TransferLine = { productId: string; sourceLocationId?: string | null; quantity: string; lotId?: string | null; serialIds?: string[]; remark?: string | null };
type CountLine = { productId: string; locationId?: string | null; lotId?: string | null; serialId?: string | null; countedQuantity: string; reason?: string | null };

type SerialSnapshot = { productId: unknown; status: unknown; warehouseId: unknown; locationId: unknown; lotId: unknown };

function balanceDimensions(dimensions: { productId: unknown; warehouseId: unknown; locationId?: unknown; lotId?: unknown; serialId?: unknown }) {
  return {
    productId: dimensions.productId,
    warehouseId: dimensions.warehouseId,
    locationId: dimensions.locationId ?? null,
    lotId: dimensions.lotId ?? null,
    serialId: dimensions.serialId ?? null,
  };
}

function serialCountQuantity(quantity: unknown): bigint {
  const amount = scaled(quantity);
  if (amount !== 0n && amount !== 10_000n) throw new HttpError(422, 'SERIAL_COUNT_INVALID', 'Serial counts must be zero or one');
  return amount;
}

function serialCountSnapshot(serial: SerialSnapshot | null, productId: string, warehouseId: string, requestedLocationId?: unknown, requestedLotId?: unknown) {
  if (!serial || str(serial.productId) !== productId || str(serial.status) !== 'IN_STOCK' || str(serial.warehouseId) !== warehouseId) {
    throw new HttpError(422, 'INVALID_SERIAL', 'Serial must be in stock in this count warehouse');
  }
  const locationId = serial.locationId == null ? null : str(serial.locationId);
  const lotId = serial.lotId == null ? null : str(serial.lotId);
  if (requestedLocationId !== undefined && (requestedLocationId == null ? locationId !== null : str(requestedLocationId) !== locationId)) throw new HttpError(422, 'SERIAL_LOCATION_MISMATCH', 'Serial location does not match the count line');
  if (requestedLotId !== undefined && (requestedLotId == null ? lotId !== null : str(requestedLotId) !== lotId)) throw new HttpError(422, 'SERIAL_LOT_MISMATCH', 'Serial lot does not match the count line');
  return { locationId, lotId };
}

function assertSerialCountCurrent(serial: SerialSnapshot | null, warehouseId: string, locationId: unknown, lotId: unknown): void {
  const sameNullableId = (left: unknown, right: unknown) => left == null ? right == null : right != null && str(left) === str(right);
  if (!serial || str(serial.status) !== 'IN_STOCK' || str(serial.warehouseId) !== warehouseId
    || !sameNullableId(serial.locationId, locationId) || !sameNullableId(serial.lotId, lotId)) {
    throw new HttpError(409, 'SERIAL_LOCATION_CHANGED', 'A counted serial is no longer in the same warehouse and inventory dimension');
  }
}

function serialCountDelta(countedQuantity: unknown, systemQuantity: unknown): bigint {
  const delta = serialCountQuantity(countedQuantity) - scaled(systemQuantity);
  if (delta !== -10_000n && delta !== 0n) throw new HttpError(422, 'SERIAL_COUNT_INVALID', 'A count cannot add a serial that is absent from its inventory balance');
  return delta;
}

const modelLoader = () => import('../models/index.js');
const str = (value: unknown) => String(value ?? '');
const scaled = (value: unknown): bigint => { const [whole = '0', fraction = ''] = str(value).split('.'); return BigInt(whole) * 10_000n + BigInt((fraction + '0000').slice(0, 4)); };
const decimal = (value: bigint): string => `${value < 0n ? '-' : ''}${(value < 0n ? -value : value) / 10_000n}.${((value < 0n ? -value : value) % 10_000n).toString().padStart(4, '0')}`;
const val = (row: { get: (key: string) => unknown }, key: string) => str(row.get(key));

function assertWarehouse(access: Access, warehouseId: string): void {
  if (!access.isSystemAdmin && !access.warehouseIds.includes(warehouseId)) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
}

function dto(row: RecordData, documentField: 'documentNumber' = 'documentNumber'): Record<string, unknown> {
  const data = row.toJSON() as Record<string, unknown>;
  return { ...data, documentNo: data[documentField] };
}

async function activeWarehouse(models: Models, id: string, tx: Transaction): Promise<void> {
  const warehouse = await models.Warehouse.findByPk(id, { transaction: tx });
  if (!warehouse || val(warehouse, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_WAREHOUSE', 'Select an active warehouse');
}

async function currentBalance(models: Models, tx: Transaction, dimensions: { productId: string; warehouseId: string; locationId?: unknown; lotId?: unknown; serialId?: unknown }): Promise<RecordData> {
      const where = balanceDimensions(dimensions);
  await models.InventoryBalance.findOrCreate({ where, defaults: { ...where, quantityOnHand: '0.0000', quantityReserved: '0.0000', quantityInTransit: '0.0000', averageUnitCost: '0.0000', version: 0 }, transaction: tx });
  const balance = await models.InventoryBalance.findOne({ where, transaction: tx, lock: tx.LOCK.UPDATE });
  if (!balance) throw new HttpError(500, 'BALANCE_LOCK_FAILED', 'Inventory balance could not be locked');
  return balance;
}

async function loadTransfer(models: Models, id: string, tx?: Transaction, lock = false): Promise<RecordData> {
  const transfer = await models.StockTransfer.findByPk(id, {
    ...(tx ? { transaction: tx } : {}), ...(lock && tx ? { lock: tx.LOCK.UPDATE } : {}),
    include: [{ model: models.StockTransferItem, as: 'items', include: [{ model: models.Product, as: 'product' }, { model: models.InventoryLot, as: 'lot' }, { model: models.InventorySerial, as: 'serial' }] }],
  }) as unknown as RecordData | null;
  if (!transfer) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
  return transfer;
}

function guardTransfer(access: Access, transfer: RecordData, both = false): void {
  const source = val(transfer, 'sourceWarehouseId'); const destination = val(transfer, 'destinationWarehouseId');
  if (both) { assertWarehouse(access, source); assertWarehouse(access, destination); return; }
  if (!access.isSystemAdmin && !access.warehouseIds.includes(source) && !access.warehouseIds.includes(destination)) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found');
}

function transferBody(transfer: RecordData): Record<string, unknown> { return dto(transfer); }

async function createTransfer(input: Record<string, unknown>, access: Access, key: string | undefined, requestId: string): Promise<InventoryResult> {
  const sourceId = str(input.sourceWarehouseId); const destinationId = str(input.destinationWarehouseId);
  if (sourceId === destinationId) throw new HttpError(422, 'WAREHOUSE_TRANSFER_INVALID', 'Source and destination warehouses must differ');
  assertWarehouse(access, sourceId); assertWarehouse(access, destinationId);
  return runIdempotent('POST:/api/v1/stock-transfers', access.userId, key, input, async (models, tx) => {
    await activeWarehouse(models, sourceId, tx); await activeWarehouse(models, destinationId, tx);
    const date = input.transactionAt ? new Date(str(input.transactionAt)) : new Date();
    const documentNumber = await nextDocumentNo(models, tx, 'TRANSFER', 'TR', date);
    const transfer = await models.StockTransfer.create({ documentNumber, sourceWarehouseId: sourceId, destinationWarehouseId: destinationId, status: 'DRAFT', transferDate: date, remark: input.remark ?? null, createdBy: access.userId, version: 1 }, { transaction: tx });
    let lineNumber = 1;
    for (const line of input.items as TransferLine[]) {
      const product = await models.Product.findByPk(line.productId, { transaction: tx, lock: tx.LOCK.UPDATE });
      if (!product || val(product, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_PRODUCT', 'An item references an unavailable product');
      const tracking = val(product, 'trackingType'); const quantity = scaled(line.quantity);
      if (tracking === 'NORMAL' && (line.lotId || line.serialIds?.length)) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Normal products cannot specify lot or serial data');
      if (tracking === 'LOT') {
        if (!line.lotId) throw new HttpError(422, 'LOT_REQUIRED', 'Lot-tracked transfers require a lot');
        const lot = await models.InventoryLot.findByPk(line.lotId, { transaction: tx });
        if (!lot || val(lot, 'productId') !== line.productId || val(lot, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_LOT', 'Lot does not belong to the selected product');
      }
      if (tracking === 'SERIAL') {
        if (quantity % 10_000n !== 0n || BigInt(line.serialIds?.length ?? 0) !== quantity / 10_000n) throw new HttpError(422, 'SERIAL_QUANTITY_MISMATCH', 'Select exactly one serial for each unit');
        for (const serialId of line.serialIds ?? []) {
          const serial = await models.InventorySerial.findByPk(serialId, { transaction: tx, lock: tx.LOCK.UPDATE });
          if (!serial || val(serial, 'productId') !== line.productId || val(serial, 'warehouseId') !== sourceId || val(serial, 'status') !== 'IN_STOCK') throw new HttpError(422, 'SERIAL_UNAVAILABLE', 'A selected serial is not available in the source warehouse');
          await models.StockTransferItem.create({ transferId: transfer.get('id'), lineNumber: lineNumber++, productId: line.productId, sourceLocationId: line.sourceLocationId ?? serial.get('locationId') ?? null, lotId: serial.get('lotId') ?? null, serialId, quantity: '1.0000', unitCost: '0.0000', remark: line.remark ?? null }, { transaction: tx });
        }
      } else {
        if (line.sourceLocationId) {
          const location = await models.WarehouseLocation.findOne({ where: { id: line.sourceLocationId, warehouseId: sourceId, status: 'ACTIVE' }, transaction: tx });
          if (!location) throw new HttpError(422, 'INVALID_LOCATION', 'Source location must be active in the source warehouse');
        }
        await models.StockTransferItem.create({ transferId: transfer.get('id'), lineNumber: lineNumber++, productId: line.productId, sourceLocationId: line.sourceLocationId ?? null, lotId: line.lotId ?? null, quantity: line.quantity, unitCost: '0.0000', remark: line.remark ?? null }, { transaction: tx });
      }
    }
    await appendAudit(models, tx, access.userId, 'TRANSFER_CREATED', 'stock_transfers', str(transfer.get('id')), requestId);
    return { status: 201, body: { data: transferBody(await loadTransfer(models, str(transfer.get('id')), tx)) } };
  });
}

async function transferList(query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader(); const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20);
  const where: Record<PropertyKey, unknown> = {};
  if (query.warehouseId) { assertWarehouse(access, str(query.warehouseId)); where[Op.or] = [{ sourceWarehouseId: str(query.warehouseId) }, { destinationWarehouseId: str(query.warehouseId) }]; }
  else if (!access.isSystemAdmin) where[Op.or] = [{ sourceWarehouseId: { [Op.in]: access.warehouseIds } }, { destinationWarehouseId: { [Op.in]: access.warehouseIds } }];
  if (query.status) where.status = query.status;
  const { rows, count } = await models.StockTransfer.findAndCountAll({ where, include: [{ model: models.StockTransferItem, as: 'items' }], distinct: true, limit: pageSize, offset: (page - 1) * pageSize, order: [['transferDate', 'DESC'], ['id', 'DESC']] });
  return { status: 200, body: { data: rows.map((row) => transferBody(row as unknown as RecordData)), meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}

async function getTransfer(id: string, access: Access): Promise<InventoryResult> {
  const models = await modelLoader(); const transfer = await loadTransfer(models, id); guardTransfer(access, transfer);
  return { status: 200, body: { data: transferBody(transfer) } };
}

async function patchTransfer(id: string, body: Record<string, unknown>, access: Access, requestId: string): Promise<InventoryResult> {
  const models = await modelLoader();
  return models.StockTransfer.sequelize!.transaction(async (tx) => {
    const transfer = await loadTransfer(models, id, tx, true); guardTransfer(access, transfer, true);
    const version = Number(transfer.get('version')); if (version !== Number(body.version)) throw new HttpError(409, 'VERSION_CONFLICT', 'The transfer changed; reload it and try again', { currentVersion: version });
    if (!['DRAFT', 'REJECTED'].includes(val(transfer, 'status'))) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected transfers can be edited');
    const sourceId = str(body.sourceWarehouseId ?? transfer.get('sourceWarehouseId')); const destId = str(body.destinationWarehouseId ?? transfer.get('destinationWarehouseId'));
    if (sourceId === destId) throw new HttpError(422, 'WAREHOUSE_TRANSFER_INVALID', 'Source and destination warehouses must differ');
    assertWarehouse(access, sourceId); assertWarehouse(access, destId);
    await activeWarehouse(models, sourceId, tx); await activeWarehouse(models, destId, tx);
    if (body.items !== undefined) {
      await models.StockTransferItem.destroy({ where: { transferId: id }, transaction: tx });
      const input: Record<string, unknown> = { ...body, sourceWarehouseId: sourceId, destinationWarehouseId: destId };
      const data = input.items as TransferLine[]; let lineNumber = 1;
      for (const line of data) {
        const product = await models.Product.findByPk(line.productId, { transaction: tx, lock: tx.LOCK.UPDATE });
        if (!product || val(product, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_PRODUCT', 'An item references an unavailable product');
        if (val(product, 'trackingType') === 'SERIAL') {
          if (scaled(line.quantity) % 10_000n !== 0n || BigInt(line.serialIds?.length ?? 0) !== scaled(line.quantity) / 10_000n) throw new HttpError(422, 'SERIAL_QUANTITY_MISMATCH', 'Select exactly one serial for each unit');
          for (const serialId of line.serialIds ?? []) {
            const serial = await models.InventorySerial.findByPk(serialId, { transaction: tx, lock: tx.LOCK.UPDATE });
            if (!serial || val(serial, 'productId') !== line.productId || val(serial, 'warehouseId') !== sourceId || val(serial, 'status') !== 'IN_STOCK') throw new HttpError(422, 'SERIAL_UNAVAILABLE', 'A selected serial is not available in the source warehouse');
            await models.StockTransferItem.create({ transferId: id, lineNumber: lineNumber++, productId: line.productId, sourceLocationId: line.sourceLocationId ?? serial.get('locationId') ?? null, lotId: serial.get('lotId') ?? null, serialId, quantity: '1.0000', unitCost: '0.0000', remark: line.remark ?? null }, { transaction: tx });
          }
        } else {
          if (val(product, 'trackingType') === 'LOT' && !line.lotId) throw new HttpError(422, 'LOT_REQUIRED', 'Lot-tracked transfers require a lot');
          await models.StockTransferItem.create({ transferId: id, lineNumber: lineNumber++, productId: line.productId, sourceLocationId: line.sourceLocationId ?? null, lotId: line.lotId ?? null, quantity: line.quantity, unitCost: '0.0000', remark: line.remark ?? null }, { transaction: tx });
        }
      }
    }
    await transfer.update({ sourceWarehouseId: sourceId, destinationWarehouseId: destId, ...(body.transactionAt !== undefined ? { transferDate: body.transactionAt } : {}), ...(body.remark !== undefined ? { remark: body.remark } : {}), version: version + 1 }, { transaction: tx });
    await appendAudit(models, tx, access.userId, 'TRANSFER_UPDATED', 'stock_transfers', id, requestId);
    return { status: 200, body: { data: transferBody(await loadTransfer(models, id, tx)) } };
  });
}

async function dispatchTransfer(models: Models, tx: Transaction, transfer: RecordData, actorId: string): Promise<void> {
  const sourceId = val(transfer, 'sourceWarehouseId');
  const items = await models.StockTransferItem.findAll({ where: { transferId: transfer.get('id') }, transaction: tx, lock: tx.LOCK.UPDATE, order: [['lineNumber', 'ASC']] });
  let nextLine = Math.max(0, ...items.map((item) => Number(item.get('lineNumber')))) + 1;
  for (const item of items) {
    const productId = val(item, 'productId'); const product = await models.Product.findByPk(productId, { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!product) throw new HttpError(422, 'INVALID_PRODUCT', 'An item references a missing product');
    const tracking = val(product, 'trackingType'); const query: Record<PropertyKey, unknown> = { productId, warehouseId: sourceId, quantityOnHand: { [Op.gt]: '0' } };
    if (item.get('sourceLocationId')) query.locationId = item.get('sourceLocationId');
    if (item.get('lotId')) query.lotId = item.get('lotId');
    if (item.get('serialId')) query.serialId = item.get('serialId');
    const balances = await models.InventoryBalance.findAll({ where: query, transaction: tx, lock: tx.LOCK.UPDATE, include: tracking === 'LOT' ? [{ model: models.InventoryLot, as: 'lot', required: false }] : [], order: tracking === 'LOT' ? [[literal('CASE WHEN `lot`.`expiration_date` IS NULL THEN 1 ELSE 0 END'), 'ASC'], [{ model: models.InventoryLot, as: 'lot' }, 'expirationDate', 'ASC'], ['id', 'ASC']] : [['id', 'ASC']] });
    let remaining = scaled(item.get('quantity')); let allocationNumber = 0;
    for (const balance of balances) {
      if (remaining <= 0n) break;
      const lot = balance.get('lotId') ? await models.InventoryLot.findByPk(str(balance.get('lotId')), { transaction: tx }) : null;
      if (tracking === 'LOT' && (!lot || val(lot, 'status') !== 'ACTIVE' || (lot.get('expirationDate') && str(lot.get('expirationDate')) < new Date().toISOString().slice(0, 10)))) continue;
      const onHand = scaled(balance.get('quantityOnHand')); const available = onHand - scaled(balance.get('quantityReserved'));
      const quantity = available < remaining ? available : remaining; if (quantity <= 0n) continue;
      const locationId = balance.get('locationId') ?? null; const lotId = balance.get('lotId') ?? null; const serialId = balance.get('serialId') ?? null; const unitCost = scaled(balance.get('averageUnitCost'));
      let transferItem = item;
      if (allocationNumber === 0) {
        await item.update({ quantity: decimal(quantity), sourceLocationId: locationId, lotId, serialId, unitCost: decimal(unitCost) }, { transaction: tx });
      } else {
        transferItem = await models.StockTransferItem.create({ transferId: transfer.get('id'), lineNumber: nextLine++, productId, sourceLocationId: locationId, lotId, serialId, destinationLocationId: item.get('destinationLocationId') ?? null, quantity: decimal(quantity), unitCost: decimal(unitCost), remark: item.get('remark') ?? null }, { transaction: tx });
      }
      await balance.update({ quantityOnHand: decimal(onHand - quantity), quantityInTransit: decimal(scaled(balance.get('quantityInTransit')) + quantity), version: Number(balance.get('version')) + 1 }, { transaction: tx });
      await models.StockMovement.create({ movementKey: `transfer:${val(transfer, 'id')}:out:${val(transferItem, 'id')}`, movementType: 'TRANSFER_OUT', productId, warehouseId: sourceId, locationId, lotId, serialId, stockTransferId: transfer.get('id'), stockTransferItemId: transferItem.get('id'), quantity: decimal(quantity), balanceBefore: decimal(onHand), balanceAfter: decimal(onHand - quantity), unitCost: decimal(unitCost), averageCostAfter: decimal(unitCost), createdBy: actorId, transactionDate: transfer.get('transferDate'), remark: item.get('remark') ?? null }, { transaction: tx });
      if (serialId) {
        const serial = await models.InventorySerial.findByPk(str(serialId), { transaction: tx, lock: tx.LOCK.UPDATE });
        if (!serial || val(serial, 'status') !== 'IN_STOCK') throw new HttpError(409, 'SERIAL_UNAVAILABLE', 'A serial is no longer in stock');
        await serial.update({ status: 'IN_TRANSIT', warehouseId: null, locationId: null }, { transaction: tx });
      }
      remaining -= quantity; allocationNumber += 1;
    }
    if (remaining > 0n) throw new HttpError(422, 'INSUFFICIENT_STOCK', 'Available quantity is lower than requested quantity', { productId, shortfall: decimal(remaining) });
  }
}

async function transferCommand(id: string, action: TransferAction, body: Record<string, unknown>, access: Access, key: string | undefined, requestId: string): Promise<InventoryResult> {
  return runIdempotent(`POST:/api/v1/stock-transfers/:id/${action}`, access.userId, key, { id, ...body }, async (models, tx) => {
    const transfer = await loadTransfer(models, id, tx, true); guardTransfer(access, transfer, action === 'submit' || action === 'approve' || action === 'dispatch');
    const version = Number(transfer.get('version')); if (version !== Number(body.version)) throw new HttpError(409, 'VERSION_CONFLICT', 'The transfer changed; reload it and try again', { currentVersion: version });
    const status = val(transfer, 'status'); const now = new Date();
    if (action === 'submit') {
      if (!['DRAFT', 'REJECTED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected transfers can be submitted');
      await transfer.update({ status: 'PENDING_APPROVAL', version: version + 1 }, { transaction: tx });
    } else if (action === 'approve') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending transfers can be approved');
      await transfer.update({ status: 'APPROVED', approvedBy: access.userId, approvedAt: now, version: version + 1 }, { transaction: tx });
    } else if (action === 'reject') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending transfers can be rejected');
      await transfer.update({ status: 'REJECTED', version: version + 1 }, { transaction: tx });
    } else if (action === 'cancel') {
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'APPROVED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Dispatched transfers cannot be cancelled');
      await transfer.update({ status: 'CANCELLED', version: version + 1 }, { transaction: tx });
    } else if (action === 'dispatch') {
      if (status !== 'APPROVED') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only approved transfers can be dispatched');
      await dispatchTransfer(models, tx, transfer, access.userId);
      await transfer.update({ status: 'IN_TRANSIT', dispatchedBy: access.userId, dispatchedAt: now, version: version + 1 }, { transaction: tx });
    } else {
      if (status !== 'IN_TRANSIT') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only dispatched transfers can be received');
      const destinationId = val(transfer, 'destinationWarehouseId'); assertWarehouse(access, destinationId);
      const allItems = await models.StockTransferItem.findAll({ where: { transferId: id }, transaction: tx, lock: tx.LOCK.UPDATE, order: [['lineNumber', 'ASC']] });
      const receipts = body.items as Array<{ itemId: string; receivedQuantity: string; destinationLocationId?: string | null }>;
      if (receipts.length !== allItems.length || new Set(receipts.map((item) => item.itemId)).size !== receipts.length) throw new HttpError(422, 'RECEIPT_LINES_MISMATCH', 'Receive every transfer line exactly once');
      const receiptMap = new Map(receipts.map((receipt) => [receipt.itemId, receipt]));
      for (const item of allItems) {
        const itemId = val(item, 'id'); const receipt = receiptMap.get(itemId);
        if (!receipt || scaled(receipt.receivedQuantity) !== scaled(item.get('quantity'))) throw new HttpError(422, 'PARTIAL_RECEIPT_UNSUPPORTED', 'This transfer requires full receipt of every line');
        const locationId = receipt.destinationLocationId ?? null;
        if (locationId) {
          const location = await models.WarehouseLocation.findOne({ where: { id: locationId, warehouseId: destinationId, status: 'ACTIVE' }, transaction: tx });
          if (!location) throw new HttpError(422, 'INVALID_LOCATION', 'Destination location must be active in the destination warehouse');
        }
        const quantity = scaled(item.get('quantity')); const productId = val(item, 'productId'); const lotId = item.get('lotId') ?? null; const serialId = item.get('serialId') ?? null;
        const source = await models.InventoryBalance.findOne({ where: { productId, warehouseId: val(transfer, 'sourceWarehouseId'), locationId: item.get('sourceLocationId') ?? null, lotId, serialId }, transaction: tx, lock: tx.LOCK.UPDATE });
        if (!source || scaled(source.get('quantityInTransit')) < quantity) throw new HttpError(409, 'TRANSIT_BALANCE_MISSING', 'The in-transit balance does not match this transfer');
        await source.update({ quantityInTransit: decimal(scaled(source.get('quantityInTransit')) - quantity), version: Number(source.get('version')) + 1 }, { transaction: tx });
        const dest = await currentBalance(models, tx, { productId, warehouseId: destinationId, locationId, lotId, serialId });
        const before = scaled(dest.get('quantityOnHand')); const after = before + quantity; const cost = scaled(item.get('unitCost')); const oldCost = scaled(dest.get('averageUnitCost'));
        const average = before === 0n ? cost : (before * oldCost + quantity * cost + after / 2n) / after;
        await dest.update({ quantityOnHand: decimal(after), averageUnitCost: decimal(average), version: Number(dest.get('version')) + 1 }, { transaction: tx });
        await models.StockMovement.create({ movementKey: `transfer:${id}:in:${itemId}`, movementType: 'TRANSFER_IN', productId, warehouseId: destinationId, locationId, lotId, serialId, stockTransferId: id, stockTransferItemId: itemId, quantity: decimal(quantity), balanceBefore: decimal(before), balanceAfter: decimal(after), unitCost: decimal(cost), averageCostAfter: decimal(average), createdBy: access.userId, transactionDate: now, remark: item.get('remark') ?? null }, { transaction: tx });
        if (serialId) { const serial = await models.InventorySerial.findByPk(str(serialId), { transaction: tx, lock: tx.LOCK.UPDATE }); if (!serial || val(serial, 'status') !== 'IN_TRANSIT') throw new HttpError(409, 'SERIAL_UNAVAILABLE', 'A serial is no longer in transit'); await serial.update({ status: 'IN_STOCK', warehouseId: destinationId, locationId }, { transaction: tx }); }
        await item.update({ destinationLocationId: locationId }, { transaction: tx });
      }
      await transfer.update({ status: 'RECEIVED', receivedBy: access.userId, receivedAt: now, version: version + 1 }, { transaction: tx });
    }
    await appendAudit(models, tx, access.userId, `TRANSFER_${action.toUpperCase()}`, 'stock_transfers', id, requestId);
    return { status: 200, body: { data: transferBody(await loadTransfer(models, id, tx)) } };
  });
}

async function loadCount(models: Models, id: string, tx?: Transaction, lock = false): Promise<RecordData> {
  const count = await models.StockCount.findByPk(id, { ...(tx ? { transaction: tx } : {}), ...(lock && tx ? { lock: tx.LOCK.UPDATE } : {}), include: [{ model: models.StockCountItem, as: 'items', include: [{ model: models.Product, as: 'product' }, { model: models.InventoryLot, as: 'lot' }, { model: models.InventorySerial, as: 'serial' }] }] }) as unknown as RecordData | null;
  if (!count) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Resource was not found'); return count;
}

function guardCount(access: Access, count: RecordData): void { assertWarehouse(access, val(count, 'warehouseId')); }

async function createCount(input: Record<string, unknown>, access: Access, key: string | undefined, requestId: string): Promise<InventoryResult> {
  const warehouseId = str(input.warehouseId); assertWarehouse(access, warehouseId);
  return runIdempotent('POST:/api/v1/stock-counts', access.userId, key, input, async (models, tx) => {
    await activeWarehouse(models, warehouseId, tx);
    const snapshotAt = input.snapshotAt ? new Date(str(input.snapshotAt)) : new Date();
    const number = await nextDocumentNo(models, tx, 'STOCK_COUNT', 'SC', snapshotAt);
    const count = await models.StockCount.create({ documentNumber: number, warehouseId, status: 'DRAFT', snapshotAt, remark: input.remark ?? null, createdBy: access.userId, version: 1 }, { transaction: tx });
    const lines = input.lines as CountLine[]; const dimensions = new Set<string>(); let lineNumber = 1;
    for (const line of lines) {
      const product = await models.Product.findByPk(line.productId, { transaction: tx });
      if (!product || val(product, 'status') !== 'ACTIVE') throw new HttpError(422, 'INVALID_PRODUCT', 'An item references an unavailable product');
      const tracking = val(product, 'trackingType');
      let locationId = line.locationId ?? null;
      let lotId = line.lotId ?? null;
      if (tracking === 'LOT') {
        if (!lotId) throw new HttpError(422, 'LOT_REQUIRED', 'Lot-tracked count lines require a lot');
        const lot = await models.InventoryLot.findByPk(lotId, { transaction: tx });
        if (!lot || val(lot, 'productId') !== line.productId) throw new HttpError(422, 'INVALID_LOT', 'Lot does not belong to the selected product');
      } else if (tracking === 'SERIAL') {
        if (!line.serialId) throw new HttpError(422, 'SERIAL_COUNT_INVALID', 'Serial count lines require one known serial and a count of zero or one');
        serialCountQuantity(line.countedQuantity);
        const serial = await models.InventorySerial.findByPk(line.serialId, { transaction: tx, lock: tx.LOCK.UPDATE });
        const serialDimensions = serialCountSnapshot(serial as unknown as SerialSnapshot | null, line.productId, warehouseId, line.locationId, line.lotId);
        locationId = serialDimensions.locationId; lotId = serialDimensions.lotId;
      } else if (line.lotId || line.serialId) throw new HttpError(422, 'TRACKING_DATA_MISMATCH', 'Normal products cannot specify lot or serial data');
      const key = [line.productId, locationId ?? '', lotId ?? '', line.serialId ?? ''].join(':');
      if (dimensions.has(key)) throw new HttpError(422, 'DUPLICATE_COUNT_DIMENSION', 'A stock count cannot contain the same inventory dimension twice'); dimensions.add(key);
      if (input.filters && typeof input.filters === 'object') {
        const filters = input.filters as Record<string, unknown>;
        if (filters.categoryId && val(product, 'categoryId') !== str(filters.categoryId)) throw new HttpError(422, 'COUNT_FILTER_MISMATCH', 'A count line does not match its category filter');
        if (Array.isArray(filters.locationIds) && filters.locationIds.length && !filters.locationIds.includes(locationId ?? '')) throw new HttpError(422, 'COUNT_FILTER_MISMATCH', 'A count line does not match its location filter');
      }
      if (locationId) {
        const location = await models.WarehouseLocation.findOne({ where: { id: locationId, warehouseId, status: 'ACTIVE' }, transaction: tx });
        if (!location) throw new HttpError(422, 'INVALID_LOCATION', 'Count location must be active in its warehouse');
      }
      const balance = await models.InventoryBalance.findOne({ where: balanceDimensions({ productId: line.productId, warehouseId, locationId, lotId, serialId: line.serialId }), transaction: tx, lock: tx.LOCK.UPDATE });
      const systemQuantity = balance ? str(balance.get('quantityOnHand')) : '0.0000';
      if (line.serialId && scaled(systemQuantity) !== 10_000n) throw new HttpError(409, 'SERIAL_BALANCE_MISMATCH', 'An in-stock serial must have exactly one unit in its inventory balance');
      const balanceVersion = balance ? Number(balance.get('version')) : 0;
      await models.StockCountItem.create({ countId: count.get('id'), lineNumber: lineNumber++, productId: line.productId, locationId, lotId, serialId: line.serialId ?? null, systemQuantity, countedQuantity: line.countedQuantity, varianceQuantity: decimal(scaled(line.countedQuantity) - scaled(systemQuantity)), balanceVersionAtSnapshot: balanceVersion, reason: line.reason ?? null }, { transaction: tx });
    }
    await appendAudit(models, tx, access.userId, 'COUNT_CREATED', 'stock_counts', str(count.get('id')), requestId);
    return { status: 201, body: { data: dto(await loadCount(models, str(count.get('id')), tx)) } };
  });
}

async function countList(query: Record<string, unknown>, access: Access): Promise<InventoryResult> {
  const models = await modelLoader(); const page = Number(query.page ?? 1); const pageSize = Number(query.pageSize ?? 20); const where: Record<PropertyKey, unknown> = {};
  if (query.warehouseId) { assertWarehouse(access, str(query.warehouseId)); where.warehouseId = str(query.warehouseId); }
  else if (!access.isSystemAdmin) where.warehouseId = { [Op.in]: access.warehouseIds };
  if (query.status) where.status = query.status;
  const { rows, count } = await models.StockCount.findAndCountAll({ where, include: [{ model: models.StockCountItem, as: 'items' }], distinct: true, limit: pageSize, offset: (page - 1) * pageSize, order: [['snapshotAt', 'DESC'], ['id', 'DESC']] });
  return { status: 200, body: { data: rows.map((row) => dto(row as unknown as RecordData)), meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } } };
}

async function getCount(id: string, access: Access): Promise<InventoryResult> { const models = await modelLoader(); const count = await loadCount(models, id); guardCount(access, count); return { status: 200, body: { data: dto(count) } }; }

async function patchCount(id: string, body: Record<string, unknown>, access: Access, requestId: string): Promise<InventoryResult> {
  const models = await modelLoader();
  return models.StockCount.sequelize!.transaction(async (tx) => {
    const count = await loadCount(models, id, tx, true); guardCount(access, count); const version = Number(count.get('version'));
    if (version !== Number(body.version)) throw new HttpError(409, 'VERSION_CONFLICT', 'The count changed; reload it and try again', { currentVersion: version });
    if (!['DRAFT', 'REJECTED'].includes(val(count, 'status'))) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected counts can be edited');
    if (body.lines !== undefined) {
      const existing = await models.StockCountItem.findAll({ where: { countId: id }, transaction: tx, lock: tx.LOCK.UPDATE }); const byId = new Map(existing.map((item) => [val(item, 'id'), item]));
      for (const line of body.lines as Array<{ itemId: string; countedQuantity: string; reason?: string | null }>) {
        const item = byId.get(line.itemId); if (!item) throw new HttpError(422, 'INVALID_COUNT_LINE', 'A count item does not belong to this count');
        await item.update({ countedQuantity: line.countedQuantity, reason: line.reason ?? item.get('reason'), varianceQuantity: decimal(scaled(line.countedQuantity) - scaled(item.get('systemQuantity'))) }, { transaction: tx });
      }
    }
    await count.update({ ...(body.remark !== undefined ? { remark: body.remark } : {}), version: version + 1 }, { transaction: tx });
    await appendAudit(models, tx, access.userId, 'COUNT_UPDATED', 'stock_counts', id, requestId);
    return { status: 200, body: { data: dto(await loadCount(models, id, tx)) } };
  });
}

async function postCount(models: Models, tx: Transaction, count: RecordData, actorId: string, requestId: string): Promise<void> {
  const items = await models.StockCountItem.findAll({ where: { countId: count.get('id') }, transaction: tx, lock: tx.LOCK.UPDATE, order: [['lineNumber', 'ASC']] });
  const stale: string[] = []; const prepared: Array<{ item: RecordData; balance: RecordData; delta: bigint; before: bigint; after: bigint }> = [];
  for (const item of items) {
    if (item.get('countedQuantity') === null) throw new HttpError(422, 'COUNT_REQUIRED', 'Every count line needs a counted quantity');
    const dimensions = { productId: val(item, 'productId'), warehouseId: val(count, 'warehouseId'), locationId: item.get('locationId'), lotId: item.get('lotId'), serialId: item.get('serialId') };
    const balance = await currentBalance(models, tx, dimensions); const before = scaled(balance.get('quantityOnHand'));
    if (Number(balance.get('version')) !== Number(item.get('balanceVersionAtSnapshot'))) { stale.push(val(item, 'id')); continue; }
    const counted = scaled(item.get('countedQuantity')); const delta = item.get('serialId')
      ? serialCountDelta(item.get('countedQuantity'), item.get('systemQuantity'))
      : counted - scaled(item.get('systemQuantity'));
    if (item.get('serialId')) {
      const serial = await models.InventorySerial.findByPk(str(item.get('serialId')), { transaction: tx, lock: tx.LOCK.UPDATE });
      assertSerialCountCurrent(serial as unknown as SerialSnapshot | null, val(count, 'warehouseId'), item.get('locationId'), item.get('lotId'));
    }
    if (delta !== 0n && !str(item.get('reason')).trim()) throw new HttpError(422, 'COUNT_REASON_REQUIRED', 'A reason is required for every nonzero count variance', { itemId: val(item, 'id') });
    prepared.push({ item: item as unknown as RecordData, balance, delta, before, after: before + delta });
  }
  if (stale.length) throw new HttpError(409, 'COUNT_STALE', 'Inventory moved after the count snapshot; recount the affected lines', { itemIds: stale });
  for (const { item, balance, delta, before, after } of prepared) {
    if (delta === 0n) { await item.update({ varianceQuantity: '0.0000' }, { transaction: tx }); continue; }
    const product = await models.Product.findByPk(str(item.get('productId')), { transaction: tx, lock: tx.LOCK.UPDATE });
    if (!product) throw new HttpError(422, 'INVALID_PRODUCT', 'A count line references a missing product');
    const oldCost = scaled(balance.get('averageUnitCost')); const unitCost = delta > 0n ? scaled(product.get('costPrice')) : oldCost;
    const average = delta > 0n && before > 0n ? (before * oldCost + delta * unitCost + after / 2n) / after : unitCost;
    await balance.update({ quantityOnHand: decimal(after), averageUnitCost: decimal(average), version: Number(balance.get('version')) + 1 }, { transaction: tx });
    const type = delta > 0n ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT';
    await models.StockMovement.create({ movementKey: `count:${val(count, 'id')}:item:${val(item, 'id')}`, movementType: type, productId: item.get('productId'), warehouseId: count.get('warehouseId'), locationId: item.get('locationId'), lotId: item.get('lotId'), serialId: item.get('serialId'), stockCountId: count.get('id'), stockCountItemId: item.get('id'), quantity: decimal(delta > 0n ? delta : -delta), balanceBefore: decimal(before), balanceAfter: decimal(after), unitCost: decimal(unitCost), averageCostAfter: decimal(average), createdBy: actorId, transactionDate: new Date(), remark: item.get('reason') }, { transaction: tx });
    await item.update({ varianceQuantity: decimal(delta) }, { transaction: tx });
    if (item.get('serialId')) {
      const serial = await models.InventorySerial.findByPk(str(item.get('serialId')), { transaction: tx, lock: tx.LOCK.UPDATE });
      if (!serial) throw new HttpError(409, 'INVALID_SERIAL', 'A counted serial no longer exists');
      if (delta < 0n) await serial.update({ status: 'LOST', warehouseId: null, locationId: null }, { transaction: tx });
    }
  }
  await appendAudit(models, tx, actorId, 'COUNT_POSTED', 'stock_counts', val(count, 'id'), requestId);
}

async function countCommand(id: string, action: CountAction, body: Record<string, unknown>, access: Access, key: string | undefined, requestId: string): Promise<InventoryResult> {
  return runIdempotent(`POST:/api/v1/stock-counts/:id/${action}`, access.userId, key, { id, ...body }, async (models, tx) => {
    const count = await loadCount(models, id, tx, true); guardCount(access, count); const version = Number(count.get('version'));
    if (version !== Number(body.version)) throw new HttpError(409, 'VERSION_CONFLICT', 'The count changed; reload it and try again', { currentVersion: version });
    const status = val(count, 'status'); const now = new Date();
    if (action === 'submit') {
      if (!['DRAFT', 'REJECTED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only draft or rejected counts can be submitted');
      await count.update({ status: 'PENDING_APPROVAL', version: version + 1 }, { transaction: tx });
    } else if (action === 'approve') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending counts can be approved');
      await postCount(models, tx, count, access.userId, requestId);
      await count.update({ status: 'APPROVED', approvedBy: access.userId, approvedAt: now, version: version + 1 }, { transaction: tx });
    } else if (action === 'reject') {
      if (status !== 'PENDING_APPROVAL') throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Only pending counts can be rejected');
      await count.update({ status: 'REJECTED', rejectedBy: access.userId, rejectedAt: now, rejectionReason: body.reason, version: version + 1 }, { transaction: tx });
    } else {
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(status)) throw new HttpError(409, 'INVALID_DOCUMENT_STATE', 'Approved or cancelled counts cannot be cancelled');
      await count.update({ status: 'CANCELLED', version: version + 1 }, { transaction: tx });
    }
    await appendAudit(models, tx, access.userId, `COUNT_${action.toUpperCase()}`, 'stock_counts', id, requestId);
    return { status: 200, body: { data: dto(await loadCount(models, id, tx)) } };
  });
}

export const transfersCountsService = {
  createTransfer, transferList, getTransfer, patchTransfer, transferCommand,
  createCount, countList, getCount, patchCount, countCommand,
};

export const countSerialRules = { balanceDimensions, serialCountQuantity, serialCountSnapshot, assertSerialCountCurrent, serialCountDelta };
