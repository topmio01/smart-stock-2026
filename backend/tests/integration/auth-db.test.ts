import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { RequestHandler } from 'express';

const enabled = process.env.SMART_STOCK_DB_AUTH_TESTS === 'true';

function cookieValue(headers: string[], name: string): string {
  const header = headers.find((item) => item.startsWith(`${name}=`));
  assert.ok(header, `${name} cookie should be set`);
  const value = header.slice(0, header.indexOf(';')).slice(name.length + 1);
  return decodeURIComponent(value);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

describe('database-backed auth and grants (isolated development DB)', { skip: !enabled }, () => {
  let sequelize: typeof import('../../src/config/database.js').sequelize;
  let RefreshToken: typeof import('../../src/models/index.js').RefreshToken;
  let Warehouse: typeof import('../../src/models/index.js').Warehouse;
  let authService: InstanceType<typeof import('../../src/services/auth.service.js').AuthService>;
  let baseUrl = '';
  let scopeBaseUrl = '';
  let origin = '';
  let userId = '';
  let server: Server;
  let scopeServer: Server;
  const families = new Set<string>();

  before(async () => {
    assert.equal(process.env.NODE_ENV, 'development', 'DB auth tests only run in development');
    assert.ok(process.env.SMART_STOCK_DB_TEST_EMAIL?.trim(), 'Set SMART_STOCK_DB_TEST_EMAIL for the seeded STOCK_STAFF account');
    assert.ok(process.env.SMART_STOCK_DB_TEST_PASSWORD, 'Set SMART_STOCK_DB_TEST_PASSWORD to the seeded development password');
    const { sequelize: database } = await import('../../src/config/database.js');
    const models = await import('../../src/models/index.js');
    const { AuthService } = await import('../../src/services/auth.service.js');
    const { createApp } = await import('../../src/app.js');
    const { requirePermission, requireWarehouseAccess } = await import('../../src/middlewares/authorize.js');
    const { authenticate } = await import('../../src/middlewares/authenticate.js');
    const { errorHandler } = await import('../../src/middlewares/error-handler.js');
    const express = (await import('express')).default;

    sequelize = database;
    RefreshToken = models.RefreshToken;
    Warehouse = models.Warehouse;
    authService = new AuthService();
    await sequelize.authenticate();

    origin = (process.env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).find(Boolean) ?? '';
    assert.ok(origin, 'Set CORS_ORIGINS to an allowed local SPA origin');
    const passThrough: RequestHandler = (_req, _res, next) => next();
    const rateLimiters = { api: passThrough, login: passThrough, refresh: passThrough } as never;
    const app = createApp({ authService, rateLimiters, readinessCheck: () => sequelize.authenticate() });
    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // Isolated test-only endpoints exercise real DB-derived grants through the production middleware.
    const scopeApp = express();
    scopeApp.locals.resolveAccessContext = authService.resolveAccessContext.bind(authService);
    scopeApp.get('/scope/:warehouseId', authenticate, requirePermission('inventory.read'), requireWarehouseAccess((req) => (req as unknown as { params: { warehouseId: string } }).params.warehouseId), (_req, res) => res.status(200).json({ data: { allowed: true } }));
    scopeApp.get('/permission', authenticate, requirePermission('users.manage'), (_req, res) => res.status(200).json({ data: { allowed: true } }));
    scopeApp.use(errorHandler);
    scopeServer = createServer(scopeApp);
    const scopeAddress = await new Promise<AddressInfo>((resolve, reject) => {
      scopeServer.once('error', reject);
      scopeServer.listen(0, '127.0.0.1', () => resolve(scopeServer.address() as AddressInfo));
    });
    scopeBaseUrl = `http://127.0.0.1:${scopeAddress.port}`;
  });

  after(async () => {
    for (const familyId of families) {
      if (authService && userId) await authService.logout(userId, familyId);
    }
    if (scopeServer?.listening) await new Promise<void>((resolve, reject) => scopeServer.close((error) => error ? reject(error) : resolve()));
    if (server?.listening) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (sequelize) await sequelize.close();
  });

  it('reads grants from SQL and verifies login, refresh rotation/reuse, logout revocation and warehouse scope', async () => {
    const loginResponse = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: process.env.SMART_STOCK_DB_TEST_EMAIL, password: process.env.SMART_STOCK_DB_TEST_PASSWORD }),
    });
    assert.equal(loginResponse.status, 200);
    const login = await loginResponse.json() as { data: { accessToken: string; user: { id: string; roles: string[]; permissions: string[]; warehouseIds: string[] } } };
    userId = login.data.user.id;
    assert.ok(login.data.user.roles.includes('STOCK_STAFF'), 'test account must have STOCK_STAFF role');
    assert.ok(login.data.user.permissions.includes('inventory.read'), 'inventory.read must be granted by SQL role rows');
    assert.ok(login.data.user.warehouseIds.length > 0, 'test account must have a SQL warehouse grant');

    const loginCookies = loginResponse.headers.getSetCookie();
    const originalRefresh = cookieValue(loginCookies, 'smart_stock_refresh');
    const originalCsrf = cookieValue(loginCookies, 'csrfToken');
    const originalFamily = (JSON.parse(Buffer.from(login.data.accessToken.split('.')[1], 'base64url').toString()) as { jti: string }).jti;
    families.add(originalFamily);
    const initialRow = await RefreshToken.findOne({ where: { tokenHash: tokenHash(originalRefresh), familyId: originalFamily, userId } });
    assert.ok(initialRow, 'login must persist a refresh-token row');
    assert.equal(initialRow.get('revokedAt'), null);

    const meResponse = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } });
    assert.equal(meResponse.status, 200);
    const me = await meResponse.json() as { data: { id: string; permissions: string[]; warehouseIds: string[] } };
    assert.equal(me.data.id, userId);
    assert.deepEqual(me.data.permissions, login.data.user.permissions);
    assert.deepEqual(me.data.warehouseIds, login.data.user.warehouseIds);

    const allowedWarehouse = login.data.user.warehouseIds[0]!;
    const grantedScope = await fetch(`${scopeBaseUrl}/scope/${allowedWarehouse}`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } });
    assert.equal(grantedScope.status, 200);
    const allWarehouses = await Warehouse.findAll({ attributes: ['id'], raw: true }) as unknown as Array<{ id: string | number }>;
    const deniedWarehouse = allWarehouses.map((warehouse) => String(warehouse.id)).find((id) => !login.data.user.warehouseIds.includes(id));
    assert.ok(deniedWarehouse, 'STOCK_STAFF fixture must have a warehouse outside its grant');
    const deniedScope = await fetch(`${scopeBaseUrl}/scope/${deniedWarehouse}`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } });
    assert.equal(deniedScope.status, 403);
    assert.equal((await deniedScope.json() as { error: { code: string } }).error.code, 'WAREHOUSE_ACCESS_DENIED');
    const deniedPermission = await fetch(`${scopeBaseUrl}/permission`, { headers: { Authorization: `Bearer ${login.data.accessToken}` } });
    assert.equal(deniedPermission.status, 403);
    assert.equal((await deniedPermission.json() as { error: { code: string } }).error.code, 'PERMISSION_DENIED');

    const refreshResponse = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `smart_stock_refresh=${encodeURIComponent(originalRefresh)}; csrfToken=${encodeURIComponent(originalCsrf)}`, 'X-CSRF-Token': originalCsrf }, body: '{}',
    });
    assert.equal(refreshResponse.status, 200);
    const refresh = await refreshResponse.json() as { data: { accessToken: string } };
    const rotatedCookies = refreshResponse.headers.getSetCookie();
    const rotatedRefresh = cookieValue(rotatedCookies, 'smart_stock_refresh');
    const rotatedCsrf = cookieValue(rotatedCookies, 'csrfToken');
    const rotatedRow = await RefreshToken.findOne({ where: { tokenHash: tokenHash(rotatedRefresh), familyId: originalFamily, userId } });
    assert.ok(rotatedRow, 'refresh must persist the rotated token');
    assert.ok((await RefreshToken.findOne({ where: { tokenHash: tokenHash(originalRefresh) } }))?.get('revokedAt'));
    assert.equal(rotatedRow.get('revokedAt'), null);

    const reuseResponse = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `smart_stock_refresh=${encodeURIComponent(originalRefresh)}; csrfToken=${encodeURIComponent(originalCsrf)}`, 'X-CSRF-Token': originalCsrf }, body: '{}',
    });
    assert.equal(reuseResponse.status, 401);
    assert.equal((await reuseResponse.json() as { error: { code: string } }).error.code, 'REFRESH_REUSE_DETECTED');
    assert.ok((await RefreshToken.findByPk(String(rotatedRow.get('id'))))?.get('revokedAt'), 'reuse must revoke the full token family');

    const logoutLoginResponse = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: process.env.SMART_STOCK_DB_TEST_EMAIL, password: process.env.SMART_STOCK_DB_TEST_PASSWORD }),
    });
    assert.equal(logoutLoginResponse.status, 200);
    const logoutLogin = await logoutLoginResponse.json() as { data: { accessToken: string } };
    const logoutCookies = logoutLoginResponse.headers.getSetCookie();
    const logoutRefresh = cookieValue(logoutCookies, 'smart_stock_refresh');
    const logoutCsrf = cookieValue(logoutCookies, 'csrfToken');
    const logoutFamily = (JSON.parse(Buffer.from(logoutLogin.data.accessToken.split('.')[1], 'base64url').toString()) as { jti: string }).jti;
    families.add(logoutFamily);
    const logoutRow = await RefreshToken.findOne({ where: { tokenHash: tokenHash(logoutRefresh), familyId: logoutFamily, userId } });
    assert.ok(logoutRow);
    const logoutResponse = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: `Bearer ${logoutLogin.data.accessToken}`,
        Cookie: `smart_stock_refresh=${encodeURIComponent(logoutRefresh)}; csrfToken=${encodeURIComponent(logoutCsrf)}`,
        'X-CSRF-Token': logoutCsrf,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(logoutResponse.status, 204);
    assert.ok((await RefreshToken.findByPk(String(logoutRow.get('id'))))?.get('revokedAt'), 'logout must revoke its persisted refresh row');
  });
});
