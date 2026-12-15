/** @typedef {{ summary: string, security?: Array<Record<string, string[]>>, responses: Record<string, { description: string }> }} ApiOperation */

/** @type {Array<Record<string, string[]>>} */
const bearer = [{ bearerAuth: [] }];

/** @type {(summary: string, secured?: boolean, success?: string) => ApiOperation} */
const operation = (summary = '', secured = true, success = '200') => {
  return {
    summary,
    ...(secured ? { security: bearer } : {}),
    responses: {
      [success]: { description: summary },
      '400': { description: 'Invalid request' },
      '401': { description: 'Authentication required or session invalid' },
      '403': { description: 'Permission or warehouse scope denied' },
      '404': { description: 'Resource not found' },
      '409': { description: 'State or concurrency conflict' },
      '429': { description: 'Rate limit exceeded' },
      '500': { description: 'Unexpected error' },
    },
  };
};

/** @type {(listSummary: string, createSummary: string) => { get: ApiOperation, post: ApiOperation }} */
const resourcePath = (listSummary = '', createSummary = '') => {
  return { get: operation(listSummary), post: operation(createSummary, true, '201') };
};

/** @type {(summary: string) => { post: ApiOperation }} */
const commandPath = (summary = '') => {
  return { post: operation(summary, true, '200') };
};

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'SMART STOCK API',
    version: '1.0.0',
    description: 'Phased API contract. A route is available only after its module is implemented and wired into the API router.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      SuccessEnvelope: { type: 'object', required: ['data'], properties: { data: {} } },
      ErrorEnvelope: {
        type: 'object', required: ['error', 'requestId'],
        properties: {
          error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {}, requestId: { type: 'string' } } },
          requestId: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/auth/login': { post: operation('Sign in and create a refresh session', false) },
    '/auth/refresh': { post: operation('Rotate the refresh session', false) },
    '/auth/logout': { post: operation('Revoke the current refresh session') },
    '/auth/me': { get: operation('Read the current user and current grants') },

    '/products': resourcePath('List products', 'Create a product'),
    '/products/:id': { get: operation('Read a product'), put: operation('Update a product') },
    '/products/barcode/:barcode': { get: operation('Find a product by barcode') },
    '/products/:id/serials': { get: operation('List a product serials') },

    '/warehouses': resourcePath('List permitted warehouses', 'Create a warehouse'),
    '/categories': resourcePath('List categories', 'Create a category'),
    '/brands': resourcePath('List brands', 'Create a brand'),
    '/suppliers': resourcePath('List suppliers', 'Create a supplier'),
    '/units': resourcePath('List units', 'Create a unit'),
    '/warehouses/:id': { get: operation('Read a warehouse'), patch: operation('Update a warehouse'), delete: operation('Deactivate a warehouse', true, '204') },
    '/categories/:id': { get: operation('Read a category'), patch: operation('Update a category'), delete: operation('Deactivate a category', true, '204') },
    '/brands/:id': { get: operation('Read a brand'), patch: operation('Update a brand'), delete: operation('Deactivate a brand', true, '204') },
    '/suppliers/:id': { get: operation('Read a supplier'), patch: operation('Update a supplier'), delete: operation('Deactivate a supplier', true, '204') },
    '/units/:id': { get: operation('Read a unit'), patch: operation('Update a unit'), delete: operation('Deactivate a unit', true, '204') },
    '/warehouses/:warehouseId/locations': resourcePath('List warehouse locations', 'Create a warehouse location'),
    '/locations/:id': { patch: operation('Update a warehouse location'), delete: operation('Deactivate a warehouse location', true, '204') },

    '/inventory/balances': { get: operation('List inventory balances') },
    '/inventory/low-stock': { get: operation('List inventory below reorder point') },
    '/inventory/movements': { get: operation('List inventory movements') },
    '/inventory/reconciliation': { get: operation('Reconcile inventory balances against the movement ledger') },

    '/stock-in': resourcePath('List stock-in documents', 'Create a stock-in draft'),
    '/stock-in/:id': { get: operation('Read a stock-in document'), patch: operation('Edit a stock-in draft') },
    '/stock-in/:id/submit': commandPath('Submit a stock-in document'),
    '/stock-in/:id/approve': commandPath('Approve and post a stock-in document'),
    '/stock-in/:id/reject': commandPath('Reject a stock-in document'),
    '/stock-in/:id/cancel': commandPath('Cancel a stock-in document'),

    '/stock-out': resourcePath('List stock-out documents', 'Create a stock-out draft'),
    '/stock-out/:id': { get: operation('Read a stock-out document'), patch: operation('Edit a stock-out draft') },
    '/stock-out/:id/submit': commandPath('Submit a stock-out document'),
    '/stock-out/:id/approve': commandPath('Approve and post a stock-out document'),
    '/stock-out/:id/reject': commandPath('Reject a stock-out document'),
    '/stock-out/:id/cancel': commandPath('Cancel a stock-out document'),

    '/stock-transfers': resourcePath('List stock transfers', 'Create a stock transfer draft'),
    '/stock-transfers/:id': { get: operation('Read a stock transfer'), patch: operation('Edit a stock transfer draft') },
    '/stock-transfers/:id/submit': commandPath('Submit a stock transfer'),
    '/stock-transfers/:id/approve': commandPath('Approve a stock transfer'),
    '/stock-transfers/:id/reject': commandPath('Reject a stock transfer'),
    '/stock-transfers/:id/dispatch': commandPath('Dispatch a stock transfer'),
    '/stock-transfers/:id/receive': commandPath('Receive a stock transfer'),
    '/stock-transfers/:id/cancel': commandPath('Cancel a stock transfer'),

    '/stock-counts': resourcePath('List stock counts', 'Create a stock count snapshot'),
    '/stock-counts/:id': { get: operation('Read a stock count'), patch: operation('Edit a stock count draft') },
    '/stock-counts/:id/submit': commandPath('Submit a stock count'),
    '/stock-counts/:id/approve': commandPath('Approve a stock count and post its variance'),
    '/stock-counts/:id/reject': commandPath('Reject a stock count'),
    '/stock-counts/:id/cancel': commandPath('Cancel a stock count'),

    '/dashboard/summary': { get: operation('Read database-backed dashboard totals') },
    '/dashboard/series': { get: operation('Read database-backed dashboard movement series') },
    '/reports/stock-balance': { get: operation('Read a stock balance report') },
    '/reports/stock-movement': { get: operation('Read a stock movement report') },
    '/reports/stock-in': { get: operation('Read a stock-in report') },
    '/reports/stock-out': { get: operation('Read a stock-out report') },
    '/reports/stock-transfer': { get: operation('Read a stock transfer report') },
    '/reports/stock-adjustment': { get: operation('Read a stock adjustment report') },
    '/reports/low-stock': { get: operation('Read a low-stock report') },
    '/reports/out-of-stock': { get: operation('Read an out-of-stock report') },
    '/reports/inventory-valuation': { get: operation('Read inventory valuation') },
    '/reports/inventory-aging': { get: operation('Read inventory aging') },
    '/reports/expired-products': { get: operation('Read expired products') },
    '/reports/serials': { get: operation('Read a serial inventory report') },
    '/reports/suppliers': { get: operation('Read a supplier report') },
    '/notifications': { get: operation('List the current user notifications') },
    '/notifications/:id/read': { post: operation('Mark one current-user notification as read') },
    '/notifications/read-all': { post: operation('Mark all current-user notifications as read') },
  },
};
