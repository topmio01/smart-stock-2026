import assert from 'node:assert/strict';
import test from 'node:test';
const { openApiDocument } = await import('../../backend/src/services/openapi.service.ts');
const { createApiRouter } = await import('../../backend/src/routes/index.ts');

const requiredOperationsByPhase = {
  'Phase 1': [
    ['post', '/auth/login'], ['post', '/auth/refresh'], ['post', '/auth/logout'], ['get', '/auth/me'],
  ],
  'Phase 2': [
    ['get', '/products'], ['post', '/products'], ['get', '/products/:id'], ['put', '/products/:id'],
    ['get', '/products/barcode/:barcode'], ['get', '/products/:id/serials'],
  ],
  'Phase 3': [
    ['get', '/inventory/balances'], ['get', '/inventory/movements'], ['get', '/inventory/reconciliation'],
    ['get', '/stock-in'], ['post', '/stock-in'],
    ['post', '/stock-in/:id/submit'], ['post', '/stock-in/:id/approve'], ['post', '/stock-in/:id/reject'], ['post', '/stock-in/:id/cancel'],
    ['get', '/stock-out'], ['post', '/stock-out'],
    ['post', '/stock-out/:id/submit'], ['post', '/stock-out/:id/approve'], ['post', '/stock-out/:id/reject'], ['post', '/stock-out/:id/cancel'],
  ],
  'Phase 4': [
    ['get', '/stock-transfers'], ['post', '/stock-transfers'],
    ['post', '/stock-transfers/:id/submit'], ['post', '/stock-transfers/:id/approve'], ['post', '/stock-transfers/:id/reject'],
    ['post', '/stock-transfers/:id/dispatch'], ['post', '/stock-transfers/:id/receive'], ['post', '/stock-transfers/:id/cancel'],
    ['get', '/stock-counts'], ['post', '/stock-counts'],
    ['post', '/stock-counts/:id/submit'], ['post', '/stock-counts/:id/approve'], ['post', '/stock-counts/:id/reject'], ['post', '/stock-counts/:id/cancel'],
  ],
};

const passThrough = (_req, _res, next) => next();
const apiRouter = createApiRouter({}, { api: passThrough, login: passThrough, refresh: passThrough });
const mountPrefixes = [...new Set(Object.values(requiredOperationsByPhase)
  .flat()
  .map(([, path]) => `/${path.split('/')[1]}`))];
const registeredOperations = new Set();

function collectRegisteredOperations(router, prefix = '') {
  for (const layer of router.stack) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const path of paths) {
        for (const [method, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) registeredOperations.add(`${method.toLowerCase()} ${prefix}${path}`);
        }
      }
      continue;
    }

    if (Array.isArray(layer.handle?.stack)) {
      const mount = mountPrefixes.map((candidate) => layer.match(candidate)?.path).find(Boolean);
      if (mount) collectRegisteredOperations(layer.handle, `${prefix}${mount}`);
    }
  }
}

collectRegisteredOperations(apiRouter);

test('Phase 1 foundation uses the documented API version prefix', () => {
  assert.equal(openApiDocument.servers?.[0]?.url, '/api/v1');
});

for (const [phase, requiredOperations] of Object.entries(requiredOperationsByPhase)) {
  test(`${phase} OpenAPI operations from docs/api-contract.md`, () => {
    const missing = requiredOperations
      .filter(([method, path]) => !openApiDocument.paths?.[path]?.[method])
      .map(([method, path]) => `${method.toUpperCase()} ${path}`);
    assert.equal(missing.length, 0, `OpenAPI is missing ${phase} contract operations:\n${missing.join('\n')}`);
  });

  test(`${phase} API router registers implemented operations`, () => {
    const missing = requiredOperations
      .filter(([method, path]) => !registeredOperations.has(`${method} ${path}`))
      .map(([method, path]) => `${method.toUpperCase()} ${path}`);
    assert.equal(missing.length, 0, `API router does not yet register ${phase} operations:\n${missing.join('\n')}`);
  });
}

test('Phase 1 foundation defines bearer security and shared response envelopes', () => {
  assert.deepEqual(openApiDocument.components?.securitySchemes?.bearerAuth, {
    type: 'http', scheme: 'bearer', bearerFormat: 'JWT',
  });
  assert.deepEqual(openApiDocument.components?.schemas?.SuccessEnvelope?.required, ['data']);
  assert.deepEqual(openApiDocument.components?.schemas?.ErrorEnvelope?.required, ['error', 'requestId']);
});
