import { Op, UniqueConstraintError, literal } from 'sequelize';
import type { Transaction } from 'sequelize';
import type { RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error';

type ProductModels = typeof import('../models/index.js');
const productIncludes = (models: ProductModels) => [
  { model: models.Category, as: 'category', attributes: ['id', 'name'] },
  { model: models.Brand, as: 'brand', attributes: ['id', 'name'], required: false },
  { model: models.Unit, as: 'unit', attributes: ['id', 'code', 'name'] },
  { model: models.Supplier, as: 'suppliers', attributes: ['id', 'companyName'], through: { attributes: [] }, required: false },
  { model: models.ProductImage, as: 'images', attributes: ['id', 'originalName', 'mimeType', 'sizeBytes', 'isPrimary', 'color', 'sortOrder'], required: false },
  { model: models.ProductVariant, as: 'variants', attributes: ['id', 'sku', 'color', 'size', 'costPrice', 'sellingPrice', 'status'], required: false },
];

function serializeProduct(row: { toJSON: () => unknown } | null) {
  if (!row) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
  const data = row.toJSON() as Record<string, unknown>;
  const suppliers = Array.isArray(data.suppliers) ? data.suppliers as Record<string, unknown>[] : [];
  const category = data.category as Record<string, unknown> | undefined;
  const brand = data.brand as Record<string, unknown> | undefined;
  const unit = data.unit as Record<string, unknown> | undefined;
  const images = Array.isArray(data.images) ? data.images as Record<string, unknown>[] : [];
  return {
    ...data,
    categoryName: category?.name ?? null,
    brandName: brand?.name ?? null,
    supplierId: suppliers[0]?.id ?? null,
    supplierName: suppliers[0]?.companyName ?? null,
    unit: unit?.code ?? unit?.name ?? '',
    images: images.map((image) => ({ ...image, url: `/api/v1/products/${data.id}/images/${image.id}/download` })),
    variants: Array.isArray(data.variants) ? data.variants : [],
  };
}

function subtractQuantity(left: unknown, right: unknown): string {
  const scaled = (value: unknown) => {
    const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(value ?? '0'));
    if (!match) throw new HttpError(500, 'INVALID_STORED_QUANTITY', 'Stored inventory quantity is invalid');
    return BigInt(match[1]!) * 10000n + BigInt((match[2] ?? '').padEnd(4, '0') || '0');
  };
  const value = scaled(left) - scaled(right);
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${magnitude / 10000n}.${String(magnitude % 10000n).padStart(4, '0')}`;
}

function decimalAdd(left: unknown, right: unknown): string {
  const parse = (value: unknown) => { const [whole = '0', fraction = ''] = String(value ?? '0').split('.'); return BigInt(whole) * 10000n + BigInt((fraction + '0000').slice(0, 4)); };
  const value = parse(left) + parse(right); return `${value / 10000n}.${String(value % 10000n).padStart(4, '0')}`;
}

function duplicateError(error: unknown): never {
  if (error instanceof UniqueConstraintError) {
    const field = String(error.errors[0]?.path ?? '');
    const sku = field.toLowerCase().includes('sku');
    throw new HttpError(409, sku ? 'SKU_EXISTS' : 'BARCODE_EXISTS', sku ? 'SKU is already in use' : 'Barcode is already in use');
  }
  throw error;
}

const list: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? req.query.limit ?? 20)));
    const sortField = String(req.query.sortBy ?? 'name');
    const allowedSort = new Set(['sku', 'barcode', 'name', 'costPrice', 'sellingPrice', 'status', 'createdAt', 'updatedAt']);
    const sort = allowedSort.has(sortField) ? sortField : 'name';
    const direction = String(req.query.sortOrder ?? 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    const where: Record<PropertyKey, unknown> = {};
    const q = String(req.query.q ?? '').trim();
    if (q) where[Op.or] = [{ sku: { [Op.like]: `%${q}%` } }, { barcode: { [Op.like]: `%${q}%` } }, { name: { [Op.like]: `%${q}%` } }];
    for (const key of ['categoryId', 'brandId', 'status'] as const) if (req.query[key]) where[key] = req.query[key];
    const { rows, count } = await models.Product.findAndCountAll({ where, include: productIncludes(models), distinct: true, limit: pageSize, offset: (page - 1) * pageSize, order: [[sort, direction]] });
    const productIds = rows.map((row) => row.get('id'));
    const balances = productIds.length ? await models.InventoryBalance.findAll({ attributes: ['productId', 'variantId', [literal('SUM(`quantity_on_hand`)'), 'onHand']], where: { productId: { [Op.in]: productIds } }, group: ['product_id', 'variant_id'], raw: true }) as unknown as Array<{ productId: number; variantId: number | null; onHand: string }> : [];
    const onHandByProduct = new Map<string, string>();
    const onHandByVariant = new Map<string, string>();
    for (const row of balances) {
      const current = onHandByProduct.get(String(row.productId)) ?? '0.0000';
      onHandByProduct.set(String(row.productId), decimalAdd(current, row.onHand));
      if (row.variantId !== null) onHandByVariant.set(String(row.variantId), row.onHand);
    }
    res.json({ data: rows.map((row) => { const data = serializeProduct(row); data.variants = ((data.variants as Array<Record<string, unknown>> | undefined) ?? []).map((variant) => ({ ...variant, onHand: onHandByVariant.get(String(variant.id)) ?? '0.0000' })); return { ...data, onHand: onHandByProduct.get(String(row.get('id'))) ?? '0.0000' }; }), meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } });
  } catch (error) { next(error); }
};

const create: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const { supplierId, supplierIds, unit, unitId, variants, ...payload } = req.body;
    const unitRecord = unitId ? await models.Unit.findByPk(Number(unitId)) : await models.Unit.findOne({ where: { [Op.or]: [{ code: unit }, { name: unit }] } });
    if (!unitRecord) throw new HttpError(422, 'INVALID_UNIT', 'Select a valid unit');
    if (payload.categoryId && !(await models.Category.findByPk(payload.categoryId))) throw new HttpError(422, 'INVALID_CATEGORY', 'Select a valid category');
    if (payload.brandId && !(await models.Brand.findByPk(payload.brandId))) throw new HttpError(422, 'INVALID_BRAND', 'Select a valid brand');
    const linkedSuppliers = [...new Set([...(Array.isArray(supplierIds) ? supplierIds : []), ...(supplierId ? [supplierId] : [])])];
    if (linkedSuppliers.length && await models.Supplier.count({ where: { id: { [Op.in]: linkedSuppliers } } }) !== linkedSuppliers.length) throw new HttpError(422, 'INVALID_SUPPLIER', 'Select valid suppliers');
    const product = await models.Product.sequelize!.transaction(async (transaction: Transaction) => {
      const created = await models.Product.create({ ...payload, unitId: unitRecord.get('id') as number }, { transaction });
      const variantRows = Array.isArray(variants) && variants.length ? variants : [{ sku: payload.sku, costPrice: payload.costPrice ?? null, sellingPrice: payload.sellingPrice ?? null }];
      await models.ProductVariant.bulkCreate(variantRows.map((variant: Record<string, unknown>) => ({ ...variant, productId: created.get('id'), color: variant.color ?? null, size: variant.size ?? null })), { transaction });
      if (linkedSuppliers.length) await models.ProductSupplier.bulkCreate(linkedSuppliers.map((id, index) => ({ productId: created.get('id'), supplierId: id, isPreferred: index === 0 })), { transaction });
      return created;
    });
    const saved = await models.Product.findByPk(String(product.get('id')), { include: productIncludes(models) });
    res.status(201).json({ data: serializeProduct(saved) });
  } catch (error) { try { duplicateError(error); } catch (normalized) { next(normalized); } }
};

const get: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id), { include: productIncludes(models) });
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    res.json({ data: serializeProduct(product) });
  } catch (error) { next(error); }
};

const update: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id));
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    const payload = { ...req.body };
    const variants = Array.isArray(payload.variants) ? payload.variants as Array<Record<string, unknown>> : undefined;
    delete payload.variants;
    if ('unit' in payload) {
      const unit = await models.Unit.findOne({ where: { [Op.or]: [{ code: payload.unit }, { name: payload.unit }] } });
      if (!unit) throw new HttpError(422, 'INVALID_UNIT', 'Select a valid unit');
      payload.unitId = unit.get('id');
      delete payload.unit;
    }
    for (const [field, model, code] of [['categoryId', models.Category, 'INVALID_CATEGORY'], ['brandId', models.Brand, 'INVALID_BRAND']] as const) {
      if (payload[field] && !(await model.findByPk(payload[field]))) throw new HttpError(422, code, `Select a valid ${field.replace('Id', '')}`);
    }
    if (payload.trackingType && payload.trackingType !== product.get('trackingType')) {
      const hasHistory = await models.StockMovement.count({ where: { productId: product.get('id') } }) + await models.InventorySerial.count({ where: { productId: product.get('id') } });
      if (hasHistory) throw new HttpError(409, 'TRACKING_TYPE_LOCKED', 'Tracking type cannot change after serial history exists');
    }
    const supplierId = payload.supplierId as number | null | undefined;
    const supplierIds = payload.supplierIds as number[] | undefined;
    delete payload.supplierIds;
    delete payload.supplierId;
    const linked = [...new Set([...(supplierIds ?? []), ...(supplierId ? [supplierId] : [])])];
    if ((supplierId !== undefined || supplierIds !== undefined) && linked.length && await models.Supplier.count({ where: { id: { [Op.in]: linked } } }) !== linked.length) throw new HttpError(422, 'INVALID_SUPPLIER', 'Select valid suppliers');
    await product.sequelize!.transaction(async (transaction: Transaction) => {
      await product.update(payload, { transaction });
      if (variants?.length) {
        for (const variant of variants) {
          const existing = await models.ProductVariant.findOne({ where: { productId: product.get('id'), sku: variant.sku }, transaction, lock: transaction.LOCK.UPDATE });
          if (existing) await existing.update({ color: variant.color ?? null, size: variant.size ?? null, costPrice: variant.costPrice ?? null, sellingPrice: variant.sellingPrice ?? null }, { transaction });
          else await models.ProductVariant.create({ ...variant, productId: product.get('id'), color: variant.color ?? null, size: variant.size ?? null }, { transaction });
        }
      }
      if (supplierId !== undefined || supplierIds !== undefined) {
        await models.ProductSupplier.destroy({ where: { productId: product.get('id') }, transaction });
        if (linked.length) await models.ProductSupplier.bulkCreate(linked.map((id, index) => ({ productId: product.get('id'), supplierId: id, isPreferred: index === 0 })), { transaction });
      }
    });
    res.json({ data: serializeProduct(await models.Product.findByPk(String(product.get('id')), { include: productIncludes(models) })) });
  } catch (error) { try { duplicateError(error); } catch (normalized) { next(normalized); } }
};

const remove: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id));
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    const hasHistory = await models.StockMovement.count({ where: { productId: product.get('id') } });
    const hasStock = await models.InventoryBalance.count({ where: { productId: product.get('id'), [Op.or]: [{ quantityOnHand: { [Op.ne]: '0.0000' } }, { quantityReserved: { [Op.ne]: '0.0000' } }, { quantityInTransit: { [Op.ne]: '0.0000' } }] } });
    const hasImages = await models.ProductImage.count({ where: { productId: product.get('id') } });
    if (hasHistory || hasStock || hasImages) throw new HttpError(409, 'PRODUCT_HAS_HISTORY', 'Product has stock history or images; set status to INACTIVE instead');
    await product.destroy();
    res.status(204).end();
  } catch (error) { next(error); }
};

const byBarcode: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findOne({ where: { barcode: req.params.barcode }, include: productIncludes(models) });
    if (!product) throw new HttpError(404, 'BARCODE_NOT_FOUND', 'No product matches this barcode');
    res.json({ data: serializeProduct(product) });
  } catch (error) { next(error); }
};

const serials: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id));
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    const where: Record<string, unknown> = { productId: product.get('id') };
    const warehouseId = req.query.warehouseId ? String(req.query.warehouseId) : undefined;
    if (warehouseId && !req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(warehouseId)) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
    if (warehouseId) where.warehouseId = warehouseId;
    else if (!req.auth?.isSystemAdmin) where.warehouseId = { [Op.in]: req.auth?.warehouseIds ?? [] };
    if (req.query.status) where.status = req.query.status;
    const rows = await models.InventorySerial.findAll({ where, order: [['serialNumber', 'ASC']], limit: 500 });
    res.json({ data: rows });
  } catch (error) { next(error); }
};

const balances: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id));
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    const where: Record<PropertyKey, unknown> = { productId: product.get('id') };
    if (req.query.warehouseId) {
      const selected = String(req.query.warehouseId);
      if (!req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(selected)) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      where.warehouseId = selected;
    } else if (!req.auth?.isSystemAdmin) where.warehouseId = { [Op.in]: req.auth?.warehouseIds ?? [] };
    const rows = await models.InventoryBalance.findAll({ where, include: [{ model: models.Warehouse, as: 'warehouse', attributes: ['id', 'name'] }], order: [['warehouseId', 'ASC']] });
    res.json({ data: rows.map((row) => {
      const data = row.toJSON() as Record<string, unknown>;
      const warehouse = data.warehouse as Record<string, unknown> | undefined;
      return { warehouseId: data.warehouseId, warehouseName: warehouse?.name ?? '', locationId: data.locationId, quantity: data.quantityOnHand, availableQuantity: subtractQuantity(data.quantityOnHand, data.quantityReserved) };
    }) });
  } catch (error) { next(error); }
};

const movements: RequestHandler = async (req, res, next) => {
  try {
    const models = await import('../models/index.js');
    const product = await models.Product.findByPk(String(req.params.id));
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? req.query.limit ?? 20)));
    const where: Record<PropertyKey, unknown> = { productId: product.get('id') };
    if (req.query.warehouseId) {
      const selected = String(req.query.warehouseId);
      if (!req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(selected)) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      where.warehouseId = selected;
    } else if (!req.auth?.isSystemAdmin) where.warehouseId = { [Op.in]: req.auth?.warehouseIds ?? [] };
    const { rows, count } = await models.StockMovement.findAndCountAll({ where, limit: pageSize, offset: (page - 1) * pageSize, order: [['transactionAt', 'DESC'], ['id', 'DESC']] });
    res.json({ data: rows, meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } });
  } catch (error) { next(error); }
};

export const productsController = { list, create, get, update, remove, byBarcode, serials, balances, movements };
