import { Op, UniqueConstraintError } from 'sequelize';
import type { Model, ModelStatic } from 'sequelize';
import type { RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error';

type Models = typeof import('../models/index.js');
const loadModels = () => import('../models/index.js');

type Resource = 'categories' | 'brands' | 'suppliers' | 'units' | 'warehouses';
type ResourceSpec = { model: ModelStatic<Model>; searchable: string[]; orderField: string; sortable: string[]; fields: string[] };

function spec(resource: string, models: Models) {
  const specs = {
    categories: { model: models.Category, searchable: ['code', 'name'], orderField: 'name', sortable: ['code', 'name', 'status'], fields: ['code', 'name', 'description', 'parentId', 'status'] },
    brands: { model: models.Brand, searchable: ['code', 'name'], orderField: 'name', sortable: ['code', 'name', 'status'], fields: ['code', 'name', 'logoKey', 'status'] },
    suppliers: { model: models.Supplier, searchable: ['code', 'companyName', 'email'], orderField: 'companyName', sortable: ['code', 'companyName', 'name', 'status', 'creditTermDays'], fields: ['code', 'companyName', 'contactPerson', 'phone', 'email', 'address', 'taxId', 'creditTermDays', 'remark', 'status'] },
    units: { model: models.Unit, searchable: ['code', 'name', 'abbreviation'], orderField: 'name', sortable: ['code', 'name', 'abbreviation', 'status'], fields: ['code', 'name', 'baseFactor', 'abbreviation', 'decimalPlaces', 'status'] },
    warehouses: { model: models.Warehouse, searchable: ['code', 'name'], orderField: 'name', sortable: ['code', 'name', 'status'], fields: ['code', 'name', 'address', 'contactPerson', 'phone', 'status'] },
  };
  if (!(resource in specs)) throw new HttpError(404, 'RESOURCE_NOT_FOUND', 'Master data resource was not found');
  return specs[resource as Resource] as ResourceSpec;
}

export function mapMasterError(error: unknown, next: (error?: unknown) => void) {
  const candidate = error && typeof error === 'object' ? error as { name?: unknown; parent?: { code?: unknown }; original?: { code?: unknown } } : undefined;
  if (error instanceof UniqueConstraintError || candidate?.name === 'SequelizeUniqueConstraintError' || candidate?.parent?.code === 'ER_DUP_ENTRY' || candidate?.original?.code === 'ER_DUP_ENTRY') {
    return next(new HttpError(409, 'DUPLICATE_MASTER_IDENTIFIER', 'A record with this code or identifier already exists'));
  }
  return next(error);
}

function listFor(resource: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const models = await loadModels();
      const config = spec(resource, models);
      const where: Record<PropertyKey, unknown> = {};
      const query = (req.validated?.query ?? req.query) as Record<string, unknown>;
      const q = String(query.q ?? '').trim();
      if (q) where[Op.or] = config.searchable.map((field) => ({ [field]: { [Op.like]: `%${q}%` } }));
      if (query.status) where.status = query.status;
      if (resource === 'warehouses' && !req.auth?.isSystemAdmin) where.id = { [Op.in]: req.auth?.warehouseIds ?? [] };
      const page = Number(query.page ?? 1);
      const pageSize = Number(query.pageSize ?? 20);
      const [requestedSort, requestedDirection] = String(query.sort ?? '').split(':');
      if (query.sort && (!requestedSort || !config.sortable.includes(requestedSort) || !['asc', 'desc'].includes(String(requestedDirection).toLowerCase()))) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Sort field or direction is invalid');
      }
      const sortField = requestedSort ? resource === 'suppliers' && requestedSort === 'name' ? 'companyName' : requestedSort : config.orderField;
      const direction = requestedDirection?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
      const { rows, count } = await config.model.findAndCountAll({ where, limit: pageSize, offset: (page - 1) * pageSize, order: [[sortField, direction]] });
      const data = rows.map((row) => {
        const value = row.toJSON() as Record<string, unknown>;
        return { ...value, ...(resource === 'suppliers' ? { name: value.companyName } : {}) };
      });
      res.json({ data, meta: { page, pageSize, totalItems: count, totalPages: Math.ceil(count / pageSize) } });
    } catch (error) { mapMasterError(error, next); }
  };
}

function getFor(resource: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const models = await loadModels();
      const config = spec(resource, models);
      const row = await config.model.findByPk(String(req.params.id));
      if (!row) throw new HttpError(404, 'MASTER_RECORD_NOT_FOUND', 'Master data record was not found');
      if (resource === 'warehouses' && !req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(String(row.get('id')))) throw new HttpError(404, 'MASTER_RECORD_NOT_FOUND', 'Master data record was not found');
      const data = row.toJSON() as Record<string, unknown>;
      res.json({ data: { ...data, ...(resource === 'suppliers' ? { name: data.companyName } : {}) } });
    } catch (error) { next(error); }
  };
}

function createFor(resource: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const models = await loadModels();
      const config = spec(resource, models);
      const input = { ...req.body };
      if (resource === 'suppliers' && input.companyName === undefined) input.companyName = input.name;
      const body = Object.fromEntries(Object.entries(input).filter(([key]) => (config.fields as readonly string[]).includes(key)));
      const row = await config.model.create(body);
      const data = row.toJSON() as Record<string, unknown>;
      res.status(201).json({ data: { ...data, ...(resource === 'suppliers' ? { name: data.companyName } : {}) } });
    } catch (error) { mapMasterError(error, next); }
  };
}

function updateFor(resource: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const models = await loadModels();
      const config = spec(resource, models);
      const row = await config.model.findByPk(String(req.params.id));
      if (!row) throw new HttpError(404, 'MASTER_RECORD_NOT_FOUND', 'Master data record was not found');
      if (resource === 'warehouses' && !req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(String(row.get('id')))) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      const input = { ...req.body };
      if (resource === 'suppliers' && input.companyName === undefined && input.name !== undefined) input.companyName = input.name;
      const body = Object.fromEntries(Object.entries(input).filter(([key]) => (config.fields as readonly string[]).includes(key)));
      if (!Object.keys(body).length) throw new HttpError(422, 'EMPTY_UPDATE', 'At least one supported field is required');
      await row.update(body);
      const data = row.toJSON() as Record<string, unknown>;
      res.json({ data: { ...data, ...(resource === 'suppliers' ? { name: data.companyName } : {}) } });
    } catch (error) { mapMasterError(error, next); }
  };
}

function deleteFor(resource: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const models = await loadModels();
      const config = spec(resource, models);
      const row = await config.model.findByPk(String(req.params.id));
      if (!row) throw new HttpError(404, 'MASTER_RECORD_NOT_FOUND', 'Master data record was not found');
      const id = row.get('id');
      if (resource === 'categories' && await models.Product.count({ where: { categoryId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Category is referenced by products');
      if (resource === 'brands' && await models.Product.count({ where: { brandId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Brand is referenced by products');
      if (resource === 'suppliers' && await models.ProductSupplier.count({ where: { supplierId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Supplier is referenced by products');
      if (resource === 'units' && await models.Product.count({ where: { unitId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Unit is referenced by products');
      if (resource === 'warehouses' && await models.InventoryBalance.count({ where: { warehouseId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Warehouse has inventory history');
      if (resource === 'warehouses' && await models.StockDocument.count({ where: { warehouseId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Warehouse has document history');
      if (resource === 'warehouses' && await models.StockTransfer.count({ where: { [Op.or]: [{ sourceWarehouseId: id }, { destinationWarehouseId: id }] } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Warehouse has transfer history');
      if (resource === 'warehouses' && await models.StockCount.count({ where: { warehouseId: id } })) throw new HttpError(409, 'MASTER_RECORD_IN_USE', 'Warehouse has count history');
      if (resource === 'warehouses' && !req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(String(id))) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      await row.destroy();
      res.status(204).end();
    } catch (error) { next(error); }
  };
}

export const masterDataController = { listFor, getFor, createFor, updateFor, deleteFor };

export const locationsController = {
  list: (async (req, res, next) => {
    try {
      const models = await loadModels();
      const warehouseId = String(req.params.warehouseId);
      if (!req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(warehouseId)) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      const rows = await models.WarehouseLocation.findAll({ where: { warehouseId }, order: [['code', 'ASC']] });
      res.json({ data: rows });
    } catch (error) { next(error); }
  }) as RequestHandler,
  create: (async (req, res, next) => {
    try {
      const models = await loadModels();
      if (!(await models.Warehouse.findByPk(String(req.params.warehouseId)))) throw new HttpError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse was not found');
      const body = Object.fromEntries(Object.entries(req.body).filter(([key]) => ['code', 'zone', 'rack', 'shelf', 'bin', 'status'].includes(key)));
      const row = await models.WarehouseLocation.create({ ...body, warehouseId: String(req.params.warehouseId) });
      res.status(201).json({ data: row });
    } catch (error) { mapMasterError(error, next); }
  }) as RequestHandler,
  update: (async (req, res, next) => {
    try {
      const models = await loadModels();
      const row = await models.WarehouseLocation.findByPk(String(req.params.id));
      if (!row) throw new HttpError(404, 'LOCATION_NOT_FOUND', 'Location was not found');
      if (!req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(String(row.get('warehouseId')))) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      const body = Object.fromEntries(Object.entries(req.body).filter(([key]) => ['code', 'zone', 'rack', 'shelf', 'bin', 'status'].includes(key)));
      if (!Object.keys(body).length) throw new HttpError(422, 'EMPTY_UPDATE', 'At least one supported field is required');
      await row.update(body);
      res.json({ data: row });
    } catch (error) { mapMasterError(error, next); }
  }) as RequestHandler,
  remove: (async (req, res, next) => {
    try {
      const models = await loadModels();
      const row = await models.WarehouseLocation.findByPk(String(req.params.id));
      if (!row) throw new HttpError(404, 'LOCATION_NOT_FOUND', 'Location was not found');
      if (!req.auth?.isSystemAdmin && !req.auth?.warehouseIds.includes(String(row.get('warehouseId')))) throw new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse');
      if (await models.InventoryBalance.count({ where: { locationId: row.get('id') } })) throw new HttpError(409, 'LOCATION_IN_USE', 'Location is referenced by inventory');
      await row.update({ status: 'INACTIVE' });
      res.status(204).end();
    } catch (error) { next(error); }
  }) as RequestHandler,
};
