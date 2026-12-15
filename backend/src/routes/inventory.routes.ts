import { Router } from 'express';
import { inventoryController, stockInController, stockOutController } from '../controllers/inventory.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireWarehouseAccess } from '../middlewares/authorize.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { documentCommandSchema, inventoryReadQuerySchema, rejectDocumentSchema, stockInCreateSchema, stockInPatchSchema, stockOutCreateSchema, stockOutPatchSchema } from '../validators/inventory.validators.js';
import { idParamSchema } from '../validators/common.validators.js';

function documentRouter(kind: 'stock-in' | 'stock-out'): Router {
  const router = Router();
  const controller = kind === 'stock-in' ? stockInController : stockOutController;
  router.use(authenticate);
  router.get(['', '/'], requirePermission(`${kind}.read`), validateRequest(inventoryReadQuerySchema, 'query'), controller.list);
  router.post(['', '/'], requirePermission(`${kind}.create`), validateRequest(kind === 'stock-in' ? stockInCreateSchema : stockOutCreateSchema), requireWarehouseAccess((req) => String((req as unknown as { body?: { warehouseId?: string } }).body?.warehouseId ?? '')), controller.create);
  router.get('/:id', requirePermission(`${kind}.read`), validateRequest(idParamSchema, 'params'), controller.get);
  router.patch('/:id', requirePermission(`${kind}.create`), validateRequest(idParamSchema, 'params'), validateRequest(kind === 'stock-in' ? stockInPatchSchema : stockOutPatchSchema), controller.patch);
  router.post('/:id/submit', requirePermission(`${kind}.submit`), validateRequest(idParamSchema, 'params'), validateRequest(documentCommandSchema), controller.command('submit'));
  router.post('/:id/approve', requirePermission(`${kind}.approve`), validateRequest(idParamSchema, 'params'), validateRequest(documentCommandSchema), controller.command('approve'));
  router.post('/:id/reject', requirePermission(`${kind}.reject`), validateRequest(idParamSchema, 'params'), validateRequest(rejectDocumentSchema), controller.command('reject'));
  router.post('/:id/cancel', requirePermission(`${kind}.cancel`), validateRequest(idParamSchema, 'params'), validateRequest(rejectDocumentSchema), controller.command('cancel'));
  return router;
}

export function createInventoryRouter(): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/balances', requirePermission('inventory.read'), validateRequest(inventoryReadQuerySchema, 'query'), inventoryController.balances);
  router.get('/low-stock', requirePermission('inventory.read'), validateRequest(inventoryReadQuerySchema, 'query'), inventoryController.lowStock);
  router.get('/movements', requirePermission('inventory.read'), validateRequest(inventoryReadQuerySchema, 'query'), inventoryController.movements);
  router.get('/reconciliation', requirePermission('inventory.reconcile'), validateRequest(inventoryReadQuerySchema, 'query'), inventoryController.reconciliation);
  return router;
}

export const stockInRouter = documentRouter('stock-in');
export const stockOutRouter = documentRouter('stock-out');

