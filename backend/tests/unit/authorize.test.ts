import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Request, Response, NextFunction } from 'express';
import { requirePermission, requireWarehouseAccessAll } from '../../src/middlewares/authorize';
import type { AuthContext } from '../../src/middlewares/request-context';

const staff: AuthContext = {
  userId: '17', roleIds: ['4'], permissions: ['stock-in.create', 'inventory.read'],
  warehouseIds: ['3'], isSystemAdmin: false, sessionId: 'session-1',
};

async function run(middleware: (req: Request, res: Response, next: NextFunction) => unknown, auth?: AuthContext, params: Record<string, string> = {}) {
  let error: unknown;
  const req = { auth, params } as unknown as Request;
  const res = {} as Response;
  middleware(req, res, (caught?: unknown) => { error = caught; });
  return error as { status?: number; code?: string } | undefined;
}

describe('permission and warehouse middleware', () => {
  it('rejects unauthenticated access', async () => {
    const error = await run(requirePermission('stock-in.approve'));
    assert.equal(error?.status, 401);
    assert.equal(error?.code, 'UNAUTHENTICATED');
  });

  it('allows a granted permission and denies an ungranted permission', async () => {
    assert.equal(await run(requirePermission('stock-in.create'), staff), undefined);
    const denied = await run(requirePermission('stock-in.approve'), staff);
    assert.equal(denied?.status, 403);
    assert.equal(denied?.code, 'PERMISSION_DENIED');
  });

  it('allows all assigned warehouses and rejects a wrong warehouse in a multi-warehouse action', async () => {
    const route = (req: Request) => [req.params.sourceWarehouseId, req.params.destinationWarehouseId];
    assert.equal(await run(requireWarehouseAccessAll(route), staff, { sourceWarehouseId: '3', destinationWarehouseId: '3' }), undefined);
    const denied = await run(requireWarehouseAccessAll(route), staff, { sourceWarehouseId: '3', destinationWarehouseId: '4' });
    assert.equal(denied?.status, 403);
    assert.equal(denied?.code, 'WAREHOUSE_ACCESS_DENIED');
  });

  it('allows system admins across permission and warehouse boundaries', async () => {
    const admin = { ...staff, isSystemAdmin: true };
    assert.equal(await run(requirePermission('users.manage'), admin), undefined);
    assert.equal(await run(requireWarehouseAccessAll((req) => [req.params.warehouseId]), admin, { warehouseId: '999' }), undefined);
  });
});
