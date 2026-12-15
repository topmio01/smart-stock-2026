import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';

dotenv.config({ path: resolve(process.cwd(), '../.env') });

const enabled = process.env.SMART_STOCK_PHASE3_API_TESTS === 'true'
  && process.env.SMART_STOCK_SERIAL_INPUT_MIGRATION_CONFIRMED === 'true';
const baseUrl = 'http://127.0.0.1:3101';
const origin = 'http://localhost:8081';
const runId = randomUUID().replaceAll('-', '').slice(0, 12);
const productPrefix = `QA-P3-${runId}`;
const sessions: Array<{ accessToken: string; refreshCookie: string; csrfCookie: string; csrfToken: string }> = [];
const productIds: string[] = [];
const documentIds: string[] = [];
const idempotencyKeys: string[] = [];
const idempotencyActorIds: string[] = [];
let accessToken = '';
let staffToken = '';
let managerToken = '';
let readerToken = '';
let warehouseId = '';
let outsideWarehouseId = '';
let categoryId = '';
let unitId = '';
let normalProductId = '';
let serialProductId = '';

type ApiResult = { response: Response; json: any };

function newKey(label: string): string {
  const key = `${productPrefix}-${label}-${randomUUID()}`;
  idempotencyKeys.push(key);
  return key;
}

async function api(path: string, init: RequestInit = {}, token = accessToken): Promise<ApiResult> {
  const headers = new Headers(init.headers);
  headers.set('Origin', origin);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { response, json };
}

async function login(email: string) {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: process.env.SMART_STOCK_DEMO_PASSWORD }),
  });
  const json = await response.json() as any;
  assert.equal(response.status, 200, `Seeded login failed for ${email}: ${response.status} ${json?.error?.code ?? ''}`);
  const cookies = response.headers.getSetCookie();
  const refreshCookie = cookies.find((value) => value.startsWith('smart_stock_refresh='))?.split(';', 1)[0];
  const csrfCookie = cookies.find((value) => value.startsWith('csrfToken='))?.split(';', 1)[0];
  assert.ok(refreshCookie && csrfCookie, 'Login must issue refresh and CSRF cookies');
  const session = { accessToken: json.data.accessToken as string, refreshCookie, csrfCookie, csrfToken: decodeURIComponent(csrfCookie.slice('csrfToken='.length)) };
  sessions.push(session);
  return { ...session, user: json.data.user as { id: string; roles: string[]; permissions: string[]; warehouseIds: string[] } };
}

async function logout(session: (typeof sessions)[number]) {
  const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: { Origin: origin, Authorization: `Bearer ${session.accessToken}`, Cookie: `${session.refreshCookie}; ${session.csrfCookie}`, 'X-CSRF-Token': session.csrfToken, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(response.status, 204, 'Test logout must revoke its refresh family');
}

async function createProduct(trackingType: 'NORMAL' | 'SERIAL') {
  const index = productIds.length + 1;
  const result = await api('/api/v1/products', {
    method: 'POST',
    body: JSON.stringify({
      sku: `${productPrefix}-${index}`, barcode: `${productPrefix}-BAR-${index}`, name: `${productPrefix} ${trackingType}`,
      categoryId, unitId, costPrice: '10.0000', sellingPrice: '12.0000', minimumStock: '0.0000', maximumStock: null,
      reorderPoint: '0.0000', trackingType, status: 'ACTIVE',
    }),
  });
  assert.equal(result.response.status, 201, `Product create returned ${result.response.status} (${result.json?.error?.code ?? ''})`);
  const id = String(result.json.data.id);
  productIds.push(id);
  return id;
}

async function createDocument(kind: 'stock-in' | 'stock-out', payload: Record<string, unknown>, key: string, token = staffToken) {
  const result = await api(`/api/v1/${kind}`, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(payload) }, token);
  assert.equal(result.response.status, 201, `${kind} create returned ${result.response.status} (${result.json?.error?.code ?? ''})`);
  const id = String(result.json.data.id);
  documentIds.push(id);
  return result.json.data as { id: string; status: string; version: number; items: Array<{ id: string }> };
}

async function command(kind: 'stock-in' | 'stock-out', id: string, action: 'submit' | 'approve', version: number, key: string, token: string) {
  return api(`/api/v1/${kind}/${encodeURIComponent(id)}/${action}`, {
    method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ version }),
  }, token);
}

async function cleanupExactFixtures(): Promise<void> {
  if (!idempotencyActorIds.length || (!productIds.length && !documentIds.length)) return;
  const payload = JSON.stringify({ idempotencyActorIds, productIds, documentIds, idempotencyKeys });
  const script = `
    const { Op } = await import('sequelize');
    const m = await import('/app/src/models/index.ts');
    const db = m.Product.sequelize;
    const ids = JSON.parse(process.env.QA_P3_CLEANUP_IDS || '{}');
    const findRows = async (model, where, attributes, options = {}) => model.findAll({ attributes, where, raw: true, ...options });
    const asIds = (rows) => rows.map((row) => String(row.id)).sort();
    const snapshot = async () => {
      const documents = ids.documentIds.length ? await findRows(m.StockDocument, { id: { [Op.in]: ids.documentIds } }, ['id', 'status']) : [];
      const items = ids.documentIds.length ? await findRows(m.StockDocumentItem, { documentId: { [Op.in]: ids.documentIds } }, ['id', 'documentId']) : [];
      const itemIds = items.map((row) => String(row.id));
      return {
        documents,
        documentIds: asIds(documents),
        productIds: ids.productIds.length ? asIds(await findRows(m.Product, { id: { [Op.in]: ids.productIds } }, ['id'], { paranoid: false })) : [],
        movements: ids.documentIds.length ? await findRows(m.StockMovement, { stockDocumentId: { [Op.in]: ids.documentIds } }, ['id', 'stockDocumentId', 'productId', 'movementType', 'quantity', 'balanceBefore', 'balanceAfter', 'unitCost', 'averageCostAfter'], { order: [['id', 'ASC']] }) : [],
        balances: ids.productIds.length ? await findRows(m.InventoryBalance, { productId: { [Op.in]: ids.productIds } }, ['id', 'productId', 'warehouseId', 'locationId', 'lotId', 'serialId', 'quantityOnHand', 'quantityReserved', 'quantityInTransit', 'averageUnitCost', 'version'], { order: [['id', 'ASC']] }) : [],
        serials: ids.productIds.length ? await findRows(m.InventorySerial, { productId: { [Op.in]: ids.productIds } }, ['id', 'productId', 'serialNumber', 'lotId', 'warehouseId', 'locationId', 'status'], { order: [['id', 'ASC']] }) : [],
        serialInputs: itemIds.length ? await findRows(m.StockDocumentItemSerialInput, { stockDocumentItemId: { [Op.in]: itemIds } }, ['id', 'stockDocumentItemId', 'serialNumber'], { order: [['id', 'ASC']] }) : [],
        idempotency: ids.idempotencyActorIds.length && ids.idempotencyKeys.length ? await findRows(m.IdempotencyKey, { actorUserId: { [Op.in]: ids.idempotencyActorIds }, idempotencyKey: { [Op.in]: ids.idempotencyKeys } }, ['id', 'actorUserId', 'scope', 'idempotencyKey', 'requestHash', 'status', 'responseCode'], { order: [['id', 'ASC']] }) : [],
        audit: ids.documentIds.length ? await findRows(m.AuditLog, { entityType: 'stock_documents', entityId: { [Op.in]: ids.documentIds } }, ['id', 'entityType', 'entityId', 'action'], { order: [['id', 'ASC']] }) : [],
      };
    };
    const before = await snapshot();
    const movementDocumentIds = new Set(before.movements.map((row) => String(row.stockDocumentId)));
    const safeDraftDocumentIds = before.documents.filter((row) => row.status === 'DRAFT' && !movementDocumentIds.has(String(row.id))).map((row) => String(row.id)).sort();
    const safeDraftSet = new Set(safeDraftDocumentIds);
    const allItems = ids.documentIds.length ? await findRows(m.StockDocumentItem, { documentId: { [Op.in]: ids.documentIds } }, ['id', 'documentId']) : [];
    const safeDraftItemIds = allItems.filter((row) => safeDraftSet.has(String(row.documentId))).map((row) => String(row.id));
    const postedProductIds = [...new Set(before.movements.map((row) => String(row.productId)))];
    const safeProductIds = [];
    await db.transaction(async (tx) => {
      if (safeDraftItemIds.length) {
        await m.StockDocumentItemSerialInput.destroy({ where: { stockDocumentItemId: { [Op.in]: safeDraftItemIds } }, transaction: tx });
        await m.StockDocumentItem.destroy({ where: { id: { [Op.in]: safeDraftItemIds } }, transaction: tx });
      }
      if (safeDraftDocumentIds.length) await m.StockDocument.destroy({ where: { id: { [Op.in]: safeDraftDocumentIds } }, transaction: tx });
      for (const productId of ids.productIds) {
        if (postedProductIds.includes(String(productId))) continue;
        const [movementCount, balanceCount, serialCount, lotCount, itemCount] = await Promise.all([
          m.StockMovement.count({ where: { productId }, transaction: tx }),
          m.InventoryBalance.count({ where: { productId }, transaction: tx }),
          m.InventorySerial.count({ where: { productId }, transaction: tx }),
          m.InventoryLot.count({ where: { productId }, transaction: tx }),
          m.StockDocumentItem.count({ where: { productId }, transaction: tx }),
        ]);
        if (movementCount || balanceCount || serialCount || lotCount || itemCount) continue;
        safeProductIds.push(String(productId));
      }
      if (safeProductIds.length) {
        await m.ProductImage.destroy({ where: { productId: { [Op.in]: safeProductIds } }, transaction: tx });
        await m.ProductSupplier.destroy({ where: { productId: { [Op.in]: safeProductIds } }, transaction: tx });
        await m.Product.destroy({ where: { id: { [Op.in]: safeProductIds } }, force: true, transaction: tx });
      }
    });
    const after = await snapshot();
    const expectedDocumentIds = before.documentIds.filter((id) => !safeDraftSet.has(id));
    const expectedProductIds = before.productIds.filter((id) => !safeProductIds.includes(id));
    const expectedSerialInputRows = before.serialInputs.filter((row) => !safeDraftItemIds.includes(String(row.stockDocumentItemId)));
    if (JSON.stringify(after.documentIds) !== JSON.stringify(expectedDocumentIds)) throw new Error('Document cleanup differs from the exact safe-draft set');
    if (JSON.stringify(after.productIds) !== JSON.stringify(expectedProductIds)) throw new Error('Product cleanup differs from the exact no-history set');
    if (JSON.stringify(after.movements) !== JSON.stringify(before.movements)) throw new Error('Posted ledger rows changed during cleanup');
    if (JSON.stringify(after.balances) !== JSON.stringify(before.balances)) throw new Error('Inventory balance rows changed during cleanup');
    if (JSON.stringify(after.serials) !== JSON.stringify(before.serials)) throw new Error('Inventory serial rows changed during cleanup');
    if (JSON.stringify(after.serialInputs) !== JSON.stringify(expectedSerialInputRows)) throw new Error('Serial-input rows changed beyond safe draft cleanup');
    if (JSON.stringify(after.idempotency) !== JSON.stringify(before.idempotency)) throw new Error('Idempotency records changed during cleanup');
    if (JSON.stringify(after.audit) !== JSON.stringify(before.audit)) throw new Error('Audit rows changed during cleanup');
    console.log(JSON.stringify({ safeDraftDocumentIdsRemoved: safeDraftDocumentIds, safeUnpostedProductIdsRemoved: safeProductIds, preserved: { documentIds: after.documentIds, productIds: after.productIds, ledgerMovementCount: after.movements.length, balanceRows: after.balances.length, serialRows: after.serials.length, serialInputRows: after.serialInputs.length, idempotencyRows: after.idempotency.length, auditRows: after.audit.length }, beforeAfterUnchanged: { ledger: true, balances: true, serials: true, idempotency: true, audit: true } }));
    await db.close();
  `;
  const output = execFileSync('docker', [
    'compose', '-p', 'smart-stock-local', 'exec', '-T', '-e', `QA_P3_CLEANUP_IDS=${payload}`,
    'backend', 'node', '--import', 'tsx', '--input-type=module', '-e', script,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const report = JSON.parse(output.trim().split(/\r?\n/).at(-1) ?? '{}') as { safeDraftDocumentIdsRemoved: string[]; safeUnpostedProductIdsRemoved: string[]; preserved: Record<string, unknown>; beforeAfterUnchanged: Record<string, boolean> };
  assert.ok(Array.isArray(report.safeDraftDocumentIdsRemoved));
  assert.ok(Array.isArray(report.safeUnpostedProductIdsRemoved));
  assert.equal(report.beforeAfterUnchanged?.ledger, true, 'Append-only posted movements must be preserved');
  assert.equal(report.beforeAfterUnchanged?.balances, true);
  assert.equal(report.beforeAfterUnchanged?.serials, true);
  assert.equal(report.beforeAfterUnchanged?.idempotency, true);
  assert.equal(report.beforeAfterUnchanged?.audit, true);
}

describe('Phase 3 live stock-in/out API (smart-stock-local)', { skip: !enabled }, () => {
  before(async () => {
    assert.ok(process.env.SMART_STOCK_DEMO_PASSWORD, 'Root .env must provide the seeded demo password');
    const admin = await login('admin@smart-stock.local');
    accessToken = admin.accessToken;
    assert.ok(admin.user.permissions.includes('products.create'), 'ADMIN fixture must have products.create for exact product fixtures');
    const staff = await login('stock_staff@smart-stock.local');
    staffToken = staff.accessToken;
    idempotencyActorIds.push(String(staff.user.id));
    for (const permission of ['stock-in.create', 'stock-in.submit', 'stock-out.create', 'stock-out.submit', 'inventory.read', 'products.read']) {
      assert.ok(staff.user.permissions.includes(permission), `STOCK_STAFF fixture lacks ${permission}`);
    }
    const manager = await login('warehouse_manager@smart-stock.local');
    managerToken = manager.accessToken;
    idempotencyActorIds.push(String(manager.user.id));
    for (const permission of ['stock-in.approve', 'stock-out.approve', 'inventory.read', 'inventory.reconcile']) {
      assert.ok(manager.user.permissions.includes(permission), `WAREHOUSE_MANAGER fixture lacks ${permission}`);
    }
    readerToken = staff.accessToken;
    const [categories, units, warehouses] = await Promise.all([
      api('/api/v1/categories?page=1&pageSize=100'), api('/api/v1/units?page=1&pageSize=100'), api('/api/v1/warehouses?page=1&pageSize=100'),
    ]);
    for (const [name, result] of [['categories', categories], ['units', units], ['warehouses', warehouses]] as const) assert.equal(result.response.status, 200, `${name} fixture lookup failed`);
    categoryId = String(categories.json.data[0]?.id ?? '');
    unitId = String(units.json.data[0]?.id ?? '');
    const warehouseIds = (warehouses.json.data as Array<{ id: string | number }>).map((row) => String(row.id));
    warehouseId = String(staff.user.warehouseIds.find((id) => manager.user.warehouseIds.includes(id)) ?? '');
    outsideWarehouseId = warehouseIds.find((id) => !staff.user.warehouseIds.includes(id)) ?? '';
    assert.ok(categoryId && unitId && warehouseId && outsideWarehouseId, 'Seeded category, unit, and in/out-of-scope warehouses are required');
    normalProductId = await createProduct('NORMAL');
    serialProductId = await createProduct('SERIAL');
  });

  after(async () => {
    const errors: string[] = [];
    try { await cleanupExactFixtures(); } catch (error) { errors.push(`Exact DB fixture cleanup failed: ${error instanceof Error ? error.message : 'unknown error'}`); }
    for (const session of sessions) {
      try { await logout(session); } catch (error) { errors.push(`Could not revoke a QA login session: ${error instanceof Error ? error.message : 'unknown error'}`); }
    }
    assert.deepEqual(errors, [], errors.join('; '));
  });

  it('posts stock-in exactly once, rejects overdraw atomically, scopes reads, reconciles, and handles serial input', async () => {
    assert.ok(normalProductId && serialProductId, 'Product fixtures must be created');
    const inboundKey = newKey('normal-in-create');
    const inboundPayload = {
      warehouseId, reason: 'OPENING', referenceNo: `${productPrefix}-IN`,
      items: [{ productId: normalProductId, quantity: '2.0000', unitCost: '10.0000' }],
    };
    const inbound = await createDocument('stock-in', inboundPayload, inboundKey);
    const inboundReplay = await api('/api/v1/stock-in', { method: 'POST', headers: { 'Idempotency-Key': inboundKey }, body: JSON.stringify(inboundPayload) });
    assert.equal(inboundReplay.response.status, 201);
    assert.equal(String(inboundReplay.json.data.id), String(inbound.id), 'Idempotent create replay must return the same document');

    const noBalance = await api(`/api/v1/inventory/balances?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, managerToken);
    assert.equal(noBalance.response.status, 200);
    assert.equal(noBalance.json.meta.totalItems, 0, 'A draft must not create an on-hand balance');

    const submitted = await command('stock-in', inbound.id, 'submit', 1, newKey('normal-in-submit'), staffToken);
    assert.equal(submitted.response.status, 200);
    assert.equal(submitted.json.data.status, 'PENDING_APPROVAL');
    const submittedBalance = await api(`/api/v1/inventory/balances?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, managerToken);
    assert.equal(submittedBalance.json.meta.totalItems, 0, 'Submitting must not create an on-hand balance');
    const unauthorizedApproval = await command('stock-in', inbound.id, 'approve', 2, newKey('staff-approve-denied'), staffToken);
    assert.equal(unauthorizedApproval.response.status, 403, 'Stock staff must not approve documents without that grant');
    assert.equal(unauthorizedApproval.json?.error?.code, 'PERMISSION_DENIED');
    const approved = await command('stock-in', inbound.id, 'approve', 2, newKey('normal-in-approve'), managerToken);
    assert.equal(approved.response.status, 200);
    assert.equal(approved.json.data.status, 'APPROVED');
    const approvalKey = idempotencyKeys.at(-1)!;
    const approvalReplay = await command('stock-in', inbound.id, 'approve', 2, approvalKey, managerToken);
    assert.equal(approvalReplay.response.status, 200, 'Approval idempotency replay must succeed');
    assert.equal(approvalReplay.json.data.status, 'APPROVED');
    const duplicateApproval = await command('stock-in', inbound.id, 'approve', 2, newKey('normal-in-approve-again'), managerToken);
    assert.equal(duplicateApproval.response.status, 409, 'A second approval with a new key must be rejected');
    assert.equal(duplicateApproval.json?.error?.code, 'INVALID_DOCUMENT_STATE');

    const balance = await api(`/api/v1/inventory/balances?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, managerToken);
    assert.equal(balance.response.status, 200);
    assert.equal(balance.json.meta.totalItems, 1);
    assert.equal(balance.json.data[0].onHand, '2.0000');
    const movements = await api(`/api/v1/inventory/movements?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}&movementType=OPENING`, {}, managerToken);
    assert.equal(movements.response.status, 200);
    assert.equal(movements.json.meta.totalItems, 1, 'Idempotent approval must create one ledger movement');

    const outbound = await createDocument('stock-out', {
      warehouseId, reason: 'INTERNAL_USE', referenceNo: `${productPrefix}-OVERDRAW`,
      items: [{ productId: normalProductId, quantity: '3.0000', locationId: null, lotId: null }],
    }, newKey('overdraw-create'));
    const outboundSubmit = await command('stock-out', outbound.id, 'submit', 1, newKey('overdraw-submit'), staffToken);
    assert.equal(outboundSubmit.response.status, 200);
    const failedApproval = await command('stock-out', outbound.id, 'approve', 2, newKey('overdraw-approve'), managerToken);
    assert.equal(failedApproval.response.status, 422);
    assert.equal(failedApproval.json?.error?.code, 'INSUFFICIENT_STOCK');
    const balanceAfterFailure = await api(`/api/v1/inventory/balances?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, managerToken);
    assert.equal(balanceAfterFailure.json.data[0].onHand, '2.0000', 'Failed approval must not partially debit stock');
    const outboundMovements = await api(`/api/v1/inventory/movements?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}&movementType=STOCK_OUT`, {}, managerToken);
    assert.equal(outboundMovements.json.meta.totalItems, 0, 'Failed approval must not write an outbound ledger row');

    const scoped = await api(`/api/v1/inventory/balances?warehouseId=${encodeURIComponent(outsideWarehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, readerToken);
    assert.equal(scoped.response.status, 404, 'Out-of-scope warehouse read must be hidden');
    assert.equal(scoped.json?.error?.code, 'RESOURCE_NOT_FOUND');
    const reconciliation = await api(`/api/v1/inventory/reconciliation?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(normalProductId)}`, {}, managerToken);
    assert.equal(reconciliation.response.status, 200);
    assert.equal(reconciliation.json.meta.isConsistent, true);
    assert.deepEqual(reconciliation.json.data, []);

    const serialInbound = await createDocument('stock-in', {
      warehouseId, reason: 'OPENING', referenceNo: `${productPrefix}-SERIAL`,
      items: [{ productId: serialProductId, quantity: '1.0000', unitCost: '10.0000', serialNumbers: [`${productPrefix}-SERIAL-1`] }],
    }, newKey('serial-in-create'));
    const serialSubmit = await command('stock-in', serialInbound.id, 'submit', 1, newKey('serial-in-submit'), staffToken);
    assert.equal(serialSubmit.response.status, 200);
    const serialApprove = await command('stock-in', serialInbound.id, 'approve', 2, newKey('serial-in-approve'), managerToken);
    assert.equal(serialApprove.response.status, 200);
    const serials = await api(`/api/v1/products/${encodeURIComponent(serialProductId)}/serials?warehouseId=${encodeURIComponent(warehouseId)}`);
    assert.equal(serials.response.status, 200);
    assert.equal(serials.json.data.length, 1);
    assert.equal(serials.json.data[0].serialNumber, `${productPrefix}-SERIAL-1`);
    const serialReconciliation = await api(`/api/v1/inventory/reconciliation?warehouseId=${encodeURIComponent(warehouseId)}&productId=${encodeURIComponent(serialProductId)}`, {}, managerToken);
    assert.equal(serialReconciliation.response.status, 200);
    assert.equal(serialReconciliation.json.meta.isConsistent, true);
  });
});
