import { Router } from 'express';
import { countsController, transfersController } from '../controllers/transfers-counts.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireWarehouseAccessAll, requireWarehouseAccess } from '../middlewares/authorize.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { idParamSchema } from '../validators/common.validators.js';
import { inventoryReadQuerySchema } from '../validators/inventory.validators.js';
import { cancelLifecycleSchema, countCreateSchema, countPatchSchema, lifecycleSchema, rejectLifecycleSchema, transferCreateSchema, transferPatchSchema, transferReceiveSchema } from '../validators/transfers-counts.validators.js';

const transferAction = (action: 'submit' | 'approve' | 'reject' | 'dispatch' | 'receive' | 'cancel') => {
  const schema = action === 'reject' ? rejectLifecycleSchema : action === 'cancel' ? cancelLifecycleSchema : action === 'receive' ? transferReceiveSchema : lifecycleSchema;
  return [requirePermission(`transfers.${action}`), validateRequest(idParamSchema, 'params'), validateRequest(schema), transfersController.command(action)] as const;
};
const countAction = (action: 'submit' | 'approve' | 'reject' | 'cancel') => {
  const schema = action === 'reject' ? rejectLifecycleSchema : action === 'cancel' ? cancelLifecycleSchema : lifecycleSchema;
  return [requirePermission(`counts.${action}`), validateRequest(idParamSchema, 'params'), validateRequest(schema), countsController.command(action)] as const;
};

export function createTransfersRouter(): Router {
  const router = Router(); router.use(authenticate);
  router.get(['', '/'], requirePermission('transfers.read'), validateRequest(inventoryReadQuerySchema, 'query'), transfersController.list);
  router.post(['', '/'], requirePermission('transfers.create'), validateRequest(transferCreateSchema), requireWarehouseAccessAll((req) => { const body = (req as unknown as { body: { sourceWarehouseId?: string; destinationWarehouseId?: string } }).body; return [body.sourceWarehouseId ?? '', body.destinationWarehouseId ?? '']; }), transfersController.create);
  router.get('/:id', requirePermission('transfers.read'), validateRequest(idParamSchema, 'params'), transfersController.get);
  router.patch('/:id', requirePermission('transfers.create'), validateRequest(idParamSchema, 'params'), validateRequest(transferPatchSchema), transfersController.patch);
  router.post('/:id/submit', ...transferAction('submit'));
  router.post('/:id/approve', ...transferAction('approve'));
  router.post('/:id/reject', ...transferAction('reject'));
  router.post('/:id/dispatch', ...transferAction('dispatch'));
  router.post('/:id/receive', ...transferAction('receive'));
  router.post('/:id/cancel', ...transferAction('cancel'));
  return router;
}

export function createCountsRouter(): Router {
  const router = Router(); router.use(authenticate);
  router.get(['', '/'], requirePermission('counts.read'), validateRequest(inventoryReadQuerySchema, 'query'), countsController.list);
  router.post(['', '/'], requirePermission('counts.create'), validateRequest(countCreateSchema), requireWarehouseAccess((req) => String((req as unknown as { body: { warehouseId?: string } }).body.warehouseId ?? '')), countsController.create);
  router.get('/:id', requirePermission('counts.read'), validateRequest(idParamSchema, 'params'), countsController.get);
  router.patch('/:id', requirePermission('counts.create'), validateRequest(idParamSchema, 'params'), validateRequest(countPatchSchema), countsController.patch);
  router.post('/:id/submit', ...countAction('submit'));
  router.post('/:id/approve', ...countAction('approve'));
  router.post('/:id/reject', ...countAction('reject'));
  router.post('/:id/cancel', ...countAction('cancel'));
  return router;
}
