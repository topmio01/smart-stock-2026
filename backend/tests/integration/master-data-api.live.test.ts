import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';

dotenv.config({ path: resolve(process.cwd(), '../.env') });

const enabled = process.env.SMART_STOCK_PHASE2_MASTER_DATA_TESTS === 'true';
const baseUrl = 'http://127.0.0.1:3101';
const allowedOrigin = 'http://localhost:8081';
const prefix = `QA2MD-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;

type Session = {
  accessToken: string;
  refreshCookie: string;
  csrfCookie: string;
  csrfToken: string;
  user: { id: string; roles: string[]; permissions: string[]; warehouseIds: string[] };
};
type ApiResult = { response: Response; json: any };
type Resource = 'categories' | 'brands' | 'suppliers' | 'units' | 'warehouses';

const resourceSpecs: Array<{ resource: Resource; suffix: string; payload: Record<string, unknown>; update: Record<string, unknown>; updatedValue: string }> = [
  { resource: 'categories', suffix: 'CAT', payload: { name: `${prefix} category`, description: 'QA fixture' }, update: { name: `${prefix} category changed` }, updatedValue: `${prefix} category changed` },
  { resource: 'brands', suffix: 'BRAND', payload: { name: `${prefix} brand` }, update: { name: `${prefix} brand changed` }, updatedValue: `${prefix} brand changed` },
  { resource: 'suppliers', suffix: 'SUP', payload: { companyName: `${prefix} supplier`, contactPerson: 'QA', email: `${prefix.toLowerCase()}@example.invalid`, address: 'QA fixture', creditTermDays: 0 }, update: { companyName: `${prefix} supplier changed` }, updatedValue: `${prefix} supplier changed` },
  { resource: 'units', suffix: 'UNIT', payload: { name: `${prefix} unit`, abbreviation: 'qa', baseFactor: '1.00000000', decimalPlaces: 4 }, update: { name: `${prefix} unit changed` }, updatedValue: `${prefix} unit changed` },
  { resource: 'warehouses', suffix: 'WH', payload: { name: `${prefix} warehouse`, address: 'QA fixture' }, update: { name: `${prefix} warehouse changed` }, updatedValue: `${prefix} warehouse changed` },
];
const fixtureCodes = Object.fromEntries(resourceSpecs.map(({ resource, suffix }) => [resource, `${prefix}-${suffix}`])) as Record<Resource, string>;
const locationCode = `${prefix}-LOC`;
const sessions: Session[] = [];
let admin: Session;
let staff: Session;
let testWarehouseId = '';
let testLocationId = '';
let outsideWarehouseId = '';
const fixtureIds: Partial<Record<Resource, string>> = {};

async function api(path: string, init: RequestInit = {}, session?: Session): Promise<ApiResult> {
  const headers = new Headers(init.headers);
  headers.set('Origin', allowedOrigin);
  if (session) headers.set('Authorization', `Bearer ${session.accessToken}`);
  if (init.body !== undefined && typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { response, json };
}

async function login(email: string): Promise<Session> {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { Origin: allowedOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: process.env.SMART_STOCK_DEMO_PASSWORD }),
  });
  const text = await response.text();
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  assert.equal(response.status, 200, `Seeded login failed for ${email}: ${response.status} ${json?.error?.code ?? ''}`);
  const cookies = response.headers.getSetCookie();
  const refreshCookie = cookies.find((value) => value.startsWith('smart_stock_refresh='))?.split(';', 1)[0];
  const csrfCookie = cookies.find((value) => value.startsWith('csrfToken='))?.split(';', 1)[0];
  assert.ok(refreshCookie, 'Login should set a refresh cookie');
  assert.ok(csrfCookie, 'Login should set a CSRF cookie');
  const session: Session = {
    accessToken: json.data.accessToken,
    refreshCookie,
    csrfCookie,
    csrfToken: decodeURIComponent(csrfCookie.slice('csrfToken='.length)),
    user: json.data.user,
  };
  sessions.push(session);
  return session;
}

async function logout(session: Session): Promise<void> {
  const result = await api('/api/v1/auth/logout', {
    method: 'POST',
    headers: { Cookie: `${session.refreshCookie}; ${session.csrfCookie}`, 'X-CSRF-Token': session.csrfToken },
    body: '{}',
  }, session);
  assert.equal(result.response.status, 204, 'QA login session should be revoked');
}

function provisionTestWarehouseScope(): void {
  const script = `
    const m = await import('/app/src/models/index.ts');
    const existing = await m.UserWarehouse.findOne({ where: { userId: process.env.QA_MD_ADMIN_ID, warehouseId: process.env.QA_MD_WAREHOUSE_ID } });
    if (existing) throw new Error('Unexpected pre-existing ADMIN/test-warehouse association');
    await m.UserWarehouse.create({ userId: process.env.QA_MD_ADMIN_ID, warehouseId: process.env.QA_MD_WAREHOUSE_ID, grantedBy: process.env.QA_MD_ADMIN_ID });
    console.log(JSON.stringify({ created: true }));
    await m.User.sequelize.close();
  `;
  const output = execFileSync('docker', [
    'compose', '-p', 'smart-stock-local', 'exec', '-T', '-e', `QA_MD_ADMIN_ID=${admin.user.id}`, '-e', `QA_MD_WAREHOUSE_ID=${testWarehouseId}`,
    'backend', 'node', '--import', 'tsx', '--input-type=module', '-e', script,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.deepEqual(JSON.parse(output.trim().split(/\r?\n/).at(-1) ?? '{}'), { created: true });
}

function cleanupExactFixtures(): Record<string, number> {
  const cleanup = {
    prefix,
    locationCode,
    codes: fixtureCodes,
    adminId: admin?.user.id ?? '',
  };
  const script = `
    const { Op } = await import('sequelize');
    const m = await import('/app/src/models/index.ts');
    const fixture = JSON.parse(process.env.QA_MD_CLEANUP);
    const exactIds = async (model, codes) => {
      if (!codes.length) return [];
      const rows = await model.findAll({ attributes: ['id'], where: { code: { [Op.in]: codes } }, paranoid: false, raw: true });
      return rows.map((row) => String(row.id));
    };
    const categoryIds = await exactIds(m.Category, [fixture.codes.categories]);
    const brandIds = await exactIds(m.Brand, [fixture.codes.brands]);
    const supplierIds = await exactIds(m.Supplier, [fixture.codes.suppliers]);
    const unitIds = await exactIds(m.Unit, [fixture.codes.units]);
    const warehouseIds = await exactIds(m.Warehouse, [fixture.codes.warehouses]);
    const locationRows = warehouseIds.length ? await m.WarehouseLocation.findAll({ attributes: ['id'], where: { warehouseId: { [Op.in]: warehouseIds }, code: fixture.locationCode }, paranoid: false, raw: true }) : [];
    const locationIds = locationRows.map((row) => String(row.id));
    if (fixture.adminId && warehouseIds.length) await m.UserWarehouse.destroy({ where: { userId: fixture.adminId, warehouseId: { [Op.in]: warehouseIds } } });
    const forceExact = async (model, ids) => ids.length ? model.destroy({ where: { id: { [Op.in]: ids } }, force: true, paranoid: false }) : 0;
    await forceExact(m.WarehouseLocation, locationIds);
    await forceExact(m.Warehouse, warehouseIds);
    await forceExact(m.Category, categoryIds);
    await forceExact(m.Brand, brandIds);
    await forceExact(m.Supplier, supplierIds);
    await forceExact(m.Unit, unitIds);
    const remaining = {
      categories: (await exactIds(m.Category, [fixture.codes.categories])).length,
      brands: (await exactIds(m.Brand, [fixture.codes.brands])).length,
      suppliers: (await exactIds(m.Supplier, [fixture.codes.suppliers])).length,
      units: (await exactIds(m.Unit, [fixture.codes.units])).length,
      warehouses: (await exactIds(m.Warehouse, [fixture.codes.warehouses])).length,
      locations: warehouseIds.length ? await m.WarehouseLocation.count({ where: { warehouseId: { [Op.in]: warehouseIds }, code: fixture.locationCode }, paranoid: false }) : 0,
      userWarehouseGrants: fixture.adminId && warehouseIds.length ? await m.UserWarehouse.count({ where: { userId: fixture.adminId, warehouseId: { [Op.in]: warehouseIds } } }) : 0,
    };
    console.log(JSON.stringify(remaining));
    await m.User.sequelize.close();
  `;
  const output = execFileSync('docker', [
    'compose', '-p', 'smart-stock-local', 'exec', '-T', '-e', `QA_MD_CLEANUP=${JSON.stringify(cleanup)}`,
    'backend', 'node', '--import', 'tsx', '--input-type=module', '-e', script,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const remaining = JSON.parse(output.trim().split(/\r?\n/).at(-1) ?? '{}') as Record<string, number>;
  assert.deepEqual(remaining, { categories: 0, brands: 0, suppliers: 0, units: 0, warehouses: 0, locations: 0, userWarehouseGrants: 0 }, 'Exact-ID cleanup must leave no Phase 2 master-data rows or grants');
  console.log('Exact Phase 2 master-data cleanup verified:', JSON.stringify(remaining));
  return remaining;
}

describe('Phase 2 live master-data API (smart-stock-local)', { skip: !enabled }, () => {
  before(async () => {
    assert.ok(process.env.SMART_STOCK_DEMO_PASSWORD, 'The local .env must provide the seeded demo password');
    admin = await login('admin@smart-stock.local');
    staff = await login('stock_staff@smart-stock.local');
    assert.ok(admin.user.roles.includes('ADMIN'), 'ADMIN fixture required for master-data writes');
    assert.ok(staff.user.roles.includes('STOCK_STAFF'), 'STOCK_STAFF fixture required for warehouse read-scope checks');
    for (const permission of ['categories.create', 'categories.update', 'categories.deactivate', 'brands.create', 'brands.update', 'brands.deactivate', 'suppliers.create', 'suppliers.update', 'suppliers.deactivate', 'units.create', 'units.update', 'units.deactivate', 'warehouses.create', 'warehouses.update', 'warehouses.deactivate', 'warehouses.manage']) {
      assert.ok(admin.user.permissions.includes(permission), `ADMIN fixture lacks ${permission}`);
    }
    assert.ok(staff.user.permissions.includes('warehouses.read'), 'STOCK_STAFF fixture must be able to read granted warehouses');

    const warehouses = await api('/api/v1/warehouses?page=1&pageSize=100', {}, admin);
    assert.equal(warehouses.response.status, 200, 'Seeded warehouse lookup failed');
    const allSeededIds = (warehouses.json.data as Array<{ id: string | number }>).map((row) => String(row.id));
    outsideWarehouseId = allSeededIds.find((id) => !staff.user.warehouseIds.includes(id)) ?? '';
    assert.ok(outsideWarehouseId, 'Seed data must include a warehouse outside the STOCK_STAFF grant');

    for (const spec of resourceSpecs) {
      const code = fixtureCodes[spec.resource];
      const body = { code, ...(spec.resource === 'categories' ? {} : { status: 'ACTIVE' }), ...spec.payload };
      const created = await api(`/api/v1/${spec.resource}`, { method: 'POST', body: JSON.stringify(body) }, admin);
      assert.equal(created.response.status, 201, `${spec.resource} create failed (${created.response.status} ${created.json?.error?.code ?? ''})`);
      assert.equal(created.json.data.status, 'ACTIVE', `${spec.resource} status should default to ACTIVE when omitted`);
      fixtureIds[spec.resource] = String(created.json.data.id);
      if (spec.resource === 'warehouses') testWarehouseId = String(created.json.data.id);
    }
    assert.ok(testWarehouseId, 'A unique test warehouse is required');
    provisionTestWarehouseScope();
  });

  after(async () => {
    const errors: string[] = [];
    try { cleanupExactFixtures(); } catch (error) { errors.push(`Exact test-fixture cleanup failed: ${error instanceof Error ? error.message : 'unknown error'}`); }
    for (const session of sessions) {
      try { await logout(session); } catch (error) { errors.push(`Could not revoke a QA login session: ${error instanceof Error ? error.message : 'unknown error'}`); }
    }
    assert.deepEqual(errors, [], errors.join('; '));
  });

  it('registers documented detail GET routes for all master-data resources', async () => {
    const details = await Promise.all(resourceSpecs.map(({ resource }) => api(`/api/v1/${resource}/${encodeURIComponent(fixtureIds[resource] ?? '')}`, {}, admin)));
    const statuses = details.map(({ response }) => response.status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200], `Expected GET /:id success for categories, brands, suppliers, units, warehouses; got ${statuses.join(', ')}`);
  });

  it('uses documented default pagination and rejects invalid sort values', async () => {
    const failures: string[] = [];
    for (const { resource } of resourceSpecs) {
      const defaultList = await api(`/api/v1/${resource}?q=${encodeURIComponent(fixtureCodes[resource])}`, {}, admin);
      if (defaultList.response.status !== 200 || defaultList.json?.meta?.pageSize !== 20) {
        failures.push(`${resource} default pageSize expected 20, got status=${defaultList.response.status} pageSize=${defaultList.json?.meta?.pageSize}`);
      }
      const invalidSort = await api(`/api/v1/${resource}?sort=not-a-contract-field&direction=sideways`, {}, admin);
      if (invalidSort.response.status !== 400) failures.push(`${resource} invalid sort expected 400, got ${invalidSort.response.status}`);
    }
    assert.deepEqual(failures, [], failures.join('; '));
  });

  for (const spec of resourceSpecs.filter(({ resource }) => resource !== 'warehouses')) {
    it(`${spec.resource}: search, duplicate conflict, update, empty-update validation, and soft-delete`, async () => {
      const code = fixtureCodes[spec.resource];
      const list = await api(`/api/v1/${spec.resource}?q=${encodeURIComponent(code)}&page=1&pageSize=2`, {}, admin);
      assert.equal(list.response.status, 200);
      assert.equal(list.json.meta.pageSize, 2);
      assert.equal(list.json.meta.totalItems, 1);
      assert.equal(String(list.json.data[0].id), fixtureIds[spec.resource]);

      const duplicatePayload = { code, status: 'ACTIVE', ...spec.payload, ...(spec.resource === 'suppliers' ? { taxId: `${prefix}-TAX-DUP` } : {}) };
      const duplicate = await api(`/api/v1/${spec.resource}`, { method: 'POST', body: JSON.stringify(duplicatePayload) }, admin);
      assert.equal(duplicate.response.status, 409, `${spec.resource} duplicate code must conflict`);
      assert.equal(duplicate.json?.error?.code, 'DUPLICATE_MASTER_IDENTIFIER');

      const rows = list.json.data as Array<{ id: string | number }>;
      const id = String(rows[0].id);
      const updated = await api(`/api/v1/${spec.resource}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(spec.update) }, admin);
      assert.equal(updated.response.status, 200, `${spec.resource} update failed (${updated.response.status} ${updated.json?.error?.code ?? ''})`);
      const actualValue = spec.resource === 'suppliers' ? updated.json.data.companyName : updated.json.data.name;
      assert.equal(actualValue, spec.updatedValue);

      const emptyUpdate = await api(`/api/v1/${spec.resource}/${encodeURIComponent(id)}`, { method: 'PATCH', body: '{}' }, admin);
      assert.equal(emptyUpdate.response.status, 400);
      assert.equal(emptyUpdate.json?.error?.code, 'VALIDATION_ERROR');

      const removed = await api(`/api/v1/${spec.resource}/${encodeURIComponent(id)}`, { method: 'DELETE' }, admin);
      assert.equal(removed.response.status, 204, `${spec.resource} soft-delete failed (${removed.response.status} ${removed.json?.error?.code ?? ''})`);
      const afterDelete = await api(`/api/v1/${spec.resource}?q=${encodeURIComponent(code)}&page=1&pageSize=100`, {}, admin);
      assert.equal(afterDelete.response.status, 200);
      assert.equal(afterDelete.json.data.some((row: { code: string }) => row.code === code), false, `${spec.resource} soft-deleted record must be excluded from normal list`);
      const reuseCode = await api(`/api/v1/${spec.resource}`, { method: 'POST', body: JSON.stringify({ code, status: 'ACTIVE', ...spec.payload }) }, admin);
      assert.equal(reuseCode.response.status, 409, `${spec.resource} code remains reserved by the soft-deleted fixture`);
      assert.equal(reuseCode.json?.error?.code, 'DUPLICATE_MASTER_IDENTIFIER');
    });
  }

  it('filters warehouse list and location list/read/write by the authenticated warehouse grants', async () => {
    const staffWarehouses = await api('/api/v1/warehouses?page=1&pageSize=100', {}, staff);
    assert.equal(staffWarehouses.response.status, 200);
    const staffWarehouseIds = (staffWarehouses.json.data as Array<{ id: string | number }>).map((row) => String(row.id));
    assert.ok(staffWarehouseIds.length > 0);
    assert.ok(staffWarehouseIds.every((id) => staff.user.warehouseIds.includes(id)), 'Warehouse list must not include ungranted IDs');
    assert.ok(!staffWarehouseIds.includes(testWarehouseId), 'Test warehouse granted to ADMIN only must remain hidden from STOCK_STAFF');

    const failures: string[] = [];
    const permittedLocations = await api(`/api/v1/warehouses/${encodeURIComponent(staff.user.warehouseIds[0])}/locations`, {}, staff);
    if (permittedLocations.response.status !== 200) failures.push(`Granted location list expected 200, got ${permittedLocations.response.status} ${permittedLocations.json?.error?.code ?? ''}`);
    const deniedLocations = await api(`/api/v1/warehouses/${encodeURIComponent(outsideWarehouseId)}/locations`, {}, staff);
    if (deniedLocations.response.status !== 403 || deniedLocations.json?.error?.code !== 'WAREHOUSE_ACCESS_DENIED') failures.push(`Out-of-scope location list expected 403 WAREHOUSE_ACCESS_DENIED, got ${deniedLocations.response.status} ${deniedLocations.json?.error?.code ?? ''}`);
    const deniedCreate = await api(`/api/v1/warehouses/${encodeURIComponent(outsideWarehouseId)}/locations`, { method: 'POST', body: JSON.stringify({ code: `${prefix}-DENIED` }) }, staff);
    if (deniedCreate.response.status !== 403 || deniedCreate.json?.error?.code !== 'WAREHOUSE_ACCESS_DENIED') failures.push(`Out-of-scope location create expected 403 WAREHOUSE_ACCESS_DENIED, got ${deniedCreate.response.status} ${deniedCreate.json?.error?.code ?? ''}`);
    assert.deepEqual(failures, [], failures.join('; '));
  });

  it('rejects an empty category create payload', async () => {
    const invalid = await api('/api/v1/categories', { method: 'POST', body: '{}' }, admin);
    assert.equal(invalid.response.status, 400, `Invalid create returned ${invalid.response.status} (${invalid.json?.error?.code ?? ''})`);
    assert.equal(invalid.json?.error?.code, 'VALIDATION_ERROR');
  });

  it('creates a location in the explicitly granted test warehouse', async () => {
    const created = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}/locations`, {
      method: 'POST', body: JSON.stringify({ code: locationCode, zone: 'QA', rack: '01', shelf: '01', bin: '01', status: 'ACTIVE' }),
    }, admin);
    if (created.response.status === 201) testLocationId = String(created.json.data.id);
    assert.equal(created.response.status, 201, `Test location create failed (${created.response.status} ${created.json?.error?.code ?? ''})`);
  });

  it('rejects duplicate location code', async (t) => {
    if (!testLocationId) { t.skip('location create did not produce a fixture because the create path is blocked'); return; }
    const duplicateLocation = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}/locations`, {
      method: 'POST', body: JSON.stringify({ code: locationCode, zone: 'QA', status: 'ACTIVE' }),
    }, admin);
    assert.equal(duplicateLocation.response.status, 409);
  });

  it('updates and soft-deactivates the exact test location', async (t) => {
    if (!testLocationId) { t.skip('location create did not produce a fixture because the create path is blocked'); return; }
    const updated = await api(`/api/v1/locations/${encodeURIComponent(testLocationId)}`, { method: 'PATCH', body: JSON.stringify({ zone: 'QA-UPDATED' }) }, admin);
    assert.equal(updated.response.status, 200);
    assert.equal(updated.json.data.zone, 'QA-UPDATED');
    const removed = await api(`/api/v1/locations/${encodeURIComponent(testLocationId)}`, { method: 'DELETE' }, admin);
    assert.equal(removed.response.status, 204);
    const list = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}/locations`, {}, admin);
    assert.equal(list.response.status, 200);
    const deletedLocation = list.json.data.find((row: { id: string | number }) => String(row.id) === testLocationId);
    assert.equal(deletedLocation?.status, 'INACTIVE', 'Location deletion should soft-deactivate the exact location');
  });

  it('denies STOCK_STAFF master-data writes', async () => {
    const denied = await api('/api/v1/categories', { method: 'POST', body: JSON.stringify({ code: `${prefix}-DENIED`, name: `${prefix} denied` }) }, staff);
    assert.equal(denied.response.status, 403);
    assert.equal(denied.json?.error?.code, 'PERMISSION_DENIED');
  });

  it('warehouses: duplicate conflict, update, empty-update validation, and soft-delete', async () => {
    const code = fixtureCodes.warehouses;
    const rows = await api(`/api/v1/warehouses?q=${encodeURIComponent(code)}&page=1&pageSize=2`, {}, admin);
    assert.equal(rows.response.status, 200);
    assert.equal(rows.json.meta.totalItems, 1);
    const duplicate = await api('/api/v1/warehouses', { method: 'POST', body: JSON.stringify({ code, name: `${prefix} duplicate`, status: 'ACTIVE' }) }, admin);
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.json?.error?.code, 'DUPLICATE_MASTER_IDENTIFIER');
    const updated = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}`, { method: 'PATCH', body: JSON.stringify({ name: `${prefix} warehouse changed` }) }, admin);
    assert.equal(updated.response.status, 200);
    assert.equal(updated.json.data.name, `${prefix} warehouse changed`);
    const emptyUpdate = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}`, { method: 'PATCH', body: '{}' }, admin);
    assert.equal(emptyUpdate.response.status, 400);
    assert.equal(emptyUpdate.json?.error?.code, 'VALIDATION_ERROR');
    const removed = await api(`/api/v1/warehouses/${encodeURIComponent(testWarehouseId)}`, { method: 'DELETE' }, admin);
    assert.equal(removed.response.status, 204);
    const afterDelete = await api(`/api/v1/warehouses?q=${encodeURIComponent(code)}&page=1&pageSize=100`, {}, admin);
    assert.equal(afterDelete.response.status, 200);
    assert.equal(afterDelete.json.data.some((row: { code: string }) => row.code === code), false);
  });
});
