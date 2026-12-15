import { Router, type Request, type RequestHandler } from 'express';
import { phase5Controller } from '../controllers/phase5.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission } from '../middlewares/authorize.js';
import { HttpError } from '../middlewares/http-error.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { dashboardQuerySchema, notificationIdSchema, notificationQuerySchema, reportQuerySchema } from '../validators/phase5.validators.js';

function exportPermission(): RequestHandler {
  return (req: Request, _res, next) => {
    const format = (req.validated?.query as Record<string, unknown> | undefined)?.format;
    if (format && !req.auth?.isSystemAdmin && !req.auth?.permissions.includes('reports.export')) return next(new HttpError(403, 'PERMISSION_DENIED', 'You do not have permission to export reports'));
    return next();
  };
}

export function createDashboardRouter(): Router {
  const router = Router();
  router.use(authenticate, requirePermission('dashboard.read'));
  router.get('/summary', validateRequest(dashboardQuerySchema, 'query'), phase5Controller.dashboardSummary);
  router.get('/series', validateRequest(dashboardQuerySchema, 'query'), phase5Controller.dashboardSeries);
  return router;
}

export function createReportsRouter(): Router {
  const router = Router();
  router.use(authenticate, requirePermission('reports.read'));
  router.get('/stock-balance', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-balance'));
  router.get('/stock-movement', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-movement'));
  router.get('/stock-in', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-in'));
  router.get('/stock-out', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-out'));
  router.get('/stock-transfer', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-transfer'));
  router.get('/stock-adjustment', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('stock-adjustment'));
  router.get('/low-stock', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('low-stock'));
  router.get('/out-of-stock', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('out-of-stock'));
  router.get('/inventory-valuation', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('inventory-valuation'));
  router.get('/inventory-aging', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('inventory-aging'));
  router.get('/expired-products', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('expired-products'));
  router.get('/serials', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('serials'));
  router.get('/suppliers', validateRequest(reportQuerySchema, 'query'), exportPermission(), phase5Controller.report('suppliers'));
  return router;
}

export function createNotificationsRouter(): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/', validateRequest(notificationQuerySchema, 'query'), phase5Controller.notifications);
  router.post('/read-all', phase5Controller.markAllNotificationsRead);
  router.post('/:id/read', validateRequest(notificationIdSchema, 'params'), phase5Controller.markNotificationRead);
  return router;
}
