import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate';
import { requirePermission, requireWarehouseAccess } from '../middlewares/authorize';
import { masterDataController, locationsController } from '../controllers/master-data.controller';
import { validateRequest } from '../middlewares/validate-request.js';
import { idParamSchema, warehouseIdParamSchema } from '../validators/common.validators.js';
import { locationCreateSchema, locationPatchSchema, masterBodySchema, masterListQuerySchema } from '../validators/master-data.validators.js';

export function createMasterDataRouter(resource: 'categories' | 'brands' | 'suppliers' | 'units' | 'warehouses'): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/', requirePermission(`${resource}.read`), validateRequest(masterListQuerySchema(resource), 'query'), masterDataController.listFor(resource));
  router.get('/:id', requirePermission(`${resource}.read`), validateRequest(idParamSchema, 'params'), masterDataController.getFor(resource));
  router.post('/', requirePermission(`${resource}.create`), validateRequest(masterBodySchema(resource)), masterDataController.createFor(resource));
  router.patch('/:id', requirePermission(`${resource}.update`), validateRequest(idParamSchema, 'params'), validateRequest(masterBodySchema(resource, true)), masterDataController.updateFor(resource));
  router.delete('/:id', requirePermission(`${resource}.deactivate`), validateRequest(idParamSchema, 'params'), masterDataController.deleteFor(resource));
  return router;
}

export function createLocationRouter(): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  const warehouseScope = requireWarehouseAccess((req) => String((req as unknown as { params: { warehouseId?: string } }).params.warehouseId ?? ''));
  router.get('/', validateRequest(warehouseIdParamSchema, 'params'), warehouseScope, requirePermission('warehouses.read'), locationsController.list);
  router.post('/', validateRequest(warehouseIdParamSchema, 'params'), warehouseScope, requirePermission('warehouses.manage'), validateRequest(locationCreateSchema), locationsController.create);
  return router;
}

export function createLocationItemRouter(): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.patch('/:id', validateRequest(idParamSchema, 'params'), requirePermission('warehouses.manage'), validateRequest(locationPatchSchema), locationsController.update);
  router.delete('/:id', validateRequest(idParamSchema, 'params'), requirePermission('warehouses.manage'), locationsController.remove);
  return router;
}
