import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import sharp from 'sharp';

dotenv.config({ path: resolve(process.cwd(), '../.env') });

const enabled = process.env.SMART_STOCK_PHASE2_API_TESTS === 'true';
const baseUrl = 'http://127.0.0.1:3101';
const allowedOrigin = 'http://localhost:8081';

type Session = {
  accessToken: string;
  refreshCookie: string;
  csrfCookie: string;
  csrfToken: string;
  user: { id: string; roles: string[]; permissions: string[]; warehouseIds: string[] };
};

type ApiResult = { response: Response; json: any; body?: Buffer };

const sessions: Session[] = [];
const createdProducts: Array<{ id: string; sku: string }> = [];
const createdImages: Array<{ productId: string; imageId: string }> = [];
const testPrefix = `QA-P2-${randomUUID().replaceAll('-', '').slice(0, 12)}`;
let admin: Session;
let stockStaff: Session;
let categoryId: string;
let unitId: string;
let permittedWarehouseId: string;
let unpermittedWarehouseId: string;
let firstProduct: { id: string; sku: string; barcode: string; name: string };
let secondProduct: { id: string; sku: string; barcode: string; name: string };
let thirdProduct: { id: string; sku: string; barcode: string; name: string };

async function api(path: string, init: RequestInit = {}, session?: Session): Promise<ApiResult> {
  const headers = new Headers(init.headers);
  headers.set('Origin', allowedOrigin);
  if (session) headers.set('Authorization', `Bearer ${session.accessToken}`);
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  if (response.headers.get('content-type')?.startsWith('image/')) {
    return { response, json: undefined, body: Buffer.from(await response.arrayBuffer()) };
  }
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
  const json = await response.json() as any;
  assert.equal(response.status, 200, `Seeded login failed for ${email}: ${response.status} ${json?.error?.code ?? ''}`);
  const cookies = response.headers.getSetCookie();
  const refreshCookie = cookies.find((value) => value.startsWith('smart_stock_refresh='))?.split(';', 1)[0];
  const csrfCookie = cookies.find((value) => value.startsWith('csrfToken='))?.split(';', 1)[0];
  assert.ok(refreshCookie, 'Login should set a refresh cookie');
  assert.ok(csrfCookie, 'Login should set a CSRF cookie');
  const csrfToken = decodeURIComponent(csrfCookie.slice('csrfToken='.length));
  const session: Session = {
    accessToken: json.data.accessToken,
    refreshCookie,
    csrfCookie,
    csrfToken,
    user: json.data.user,
  };
  sessions.push(session);
  return session;
}

async function logout(session: Session): Promise<void> {
  const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: {
      Origin: allowedOrigin,
      Authorization: `Bearer ${session.accessToken}`,
      Cookie: `${session.refreshCookie}; ${session.csrfCookie}`,
      'X-CSRF-Token': session.csrfToken,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(response.status, 204, 'Test session logout should revoke the seeded user session');
}

function queryActiveQaProducts(): Array<{ id: string; sku: string }> {
  const script = `
    const { Op } = await import('sequelize');
    const m = await import('/app/src/models/index.ts');
    const products = await m.Product.findAll({ attributes: ['id', 'sku'], where: { sku: { [Op.like]: process.env.QA_P2_SKU_PREFIX + '%' } }, raw: true });
    const productIds = products.map((row) => String(row.id));
    const images = productIds.length ? await m.ProductImage.findAll({ attributes: ['id', 'productId'], where: { productId: { [Op.in]: productIds } }, raw: true }) : [];
    console.log(JSON.stringify({ products, images }));
    await m.Product.sequelize.close();
  `;
  const output = execFileSync('docker', [
    'compose', '-p', 'smart-stock-local', 'exec', '-T', '-e', `QA_P2_SKU_PREFIX=${testPrefix}`,
    'backend', 'node', '--import', 'tsx', '--input-type=module', '-e', script,
  ], { cwd: resolve(process.cwd(), '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(output.trim().split(/\r?\n/).at(-1) ?? '{}') as { products: Array<{ id: string; sku: string }>; images: Array<{ id: string; productId: string }> };
}

function productPayload(index: number, overrides: Record<string, unknown> = {}) {
  return {
    sku: `${testPrefix}-${index}`,
    barcode: `${testPrefix}-BAR-${index}`,
    name: `${testPrefix} sample ${index}`,
    categoryId,
    unitId,
    costPrice: '10.0000',
    sellingPrice: '12.0000',
    minimumStock: '0.0000',
    maximumStock: null,
    reorderPoint: '0.0000',
    trackingType: 'NORMAL',
    status: 'ACTIVE',
    ...overrides,
  };
}

async function createProduct(index: number) {
  const payload = productPayload(index);
  const result = await api('/api/v1/products', { method: 'POST', body: JSON.stringify(payload) }, admin);
  if (result.response.status === 201 && result.json?.data?.id) {
    createdProducts.push({ id: String(result.json.data.id), sku: payload.sku });
  }
  assert.equal(result.response.status, 201, `Product create returned ${result.response.status} (${result.json?.error?.code ?? 'no error code'})`);
  return {
    id: String(result.json.data.id),
    sku: String(result.json.data.sku),
    barcode: String(result.json.data.barcode),
    name: String(result.json.data.name),
  };
}

describe('Phase 2 live products API (smart-stock-local)', { skip: !enabled }, () => {
  before(async () => {
    assert.ok(process.env.SMART_STOCK_DEMO_PASSWORD, 'The local .env must provide SMART_STOCK_DEMO_PASSWORD');
    admin = await login('admin@smart-stock.local');
    stockStaff = await login('stock_staff@smart-stock.local');
    assert.ok(admin.user.roles.includes('ADMIN'), 'Seeded admin fixture must have the ADMIN role');
    assert.ok(stockStaff.user.roles.includes('STOCK_STAFF'), 'Seeded reader fixture must have STOCK_STAFF');
    assert.ok(stockStaff.user.permissions.includes('products.read'), 'STOCK_STAFF fixture must be able to read products');
    assert.ok(!stockStaff.user.permissions.includes('products.create'), 'STOCK_STAFF fixture must not create products');

    const [categories, units, warehouses] = await Promise.all([
      api('/api/v1/categories?page=1&pageSize=100', {}, admin),
      api('/api/v1/units?page=1&pageSize=100', {}, admin),
      api('/api/v1/warehouses?page=1&pageSize=100', {}, admin),
    ]);
    for (const [name, result] of [['categories', categories], ['units', units], ['warehouses', warehouses]] as const) {
      assert.equal(result.response.status, 200, `${name} fixture lookup returned ${result.response.status} (${result.json?.error?.code ?? ''})`);
    }
    categoryId = String(categories.json.data[0]?.id ?? '');
    unitId = String(units.json.data[0]?.id ?? '');
    assert.ok(categoryId, 'A seeded category is required for product creation');
    assert.ok(unitId, 'A seeded unit is required for product creation');

    const allWarehouseIds = (warehouses.json.data as Array<{ id: string | number }>).map((row) => String(row.id));
    permittedWarehouseId = stockStaff.user.warehouseIds[0] ?? '';
    unpermittedWarehouseId = allWarehouseIds.find((id) => !stockStaff.user.warehouseIds.includes(id)) ?? '';
    assert.ok(permittedWarehouseId, 'STOCK_STAFF fixture must have a warehouse grant');
    assert.ok(unpermittedWarehouseId, 'Seeded warehouses must include one outside the STOCK_STAFF grant');
  });

  after(async () => {
    const cleanupErrors: string[] = [];
    for (const image of [...createdImages].reverse()) {
      const result = await api(`/api/v1/products/${encodeURIComponent(image.productId)}/images/${encodeURIComponent(image.imageId)}`, { method: 'DELETE' }, admin);
      if (result.response.status !== 204 && result.response.status !== 404) {
        cleanupErrors.push(`DELETE test image ${image.imageId} returned ${result.response.status} (${result.json?.error?.code ?? 'no error code'})`);
      }
    }
    for (const product of [...createdProducts].reverse()) {
      const result = await api(`/api/v1/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' }, admin);
      if (result.response.status !== 204 && result.response.status !== 404) {
        cleanupErrors.push(`DELETE ${product.sku} returned ${result.response.status} (${result.json?.error?.code ?? 'no error code'})`);
      }
    }
    if (admin) {
      try {
        const discovered = queryActiveQaProducts();
        for (const image of discovered.images) {
          const result = await api(`/api/v1/products/${encodeURIComponent(image.productId)}/images/${encodeURIComponent(image.id)}`, { method: 'DELETE' }, admin);
          if (result.response.status !== 204 && result.response.status !== 404) cleanupErrors.push(`DELETE discovered QA image ${image.id} returned ${result.response.status}`);
        }
        for (const product of discovered.products) {
          const result = await api(`/api/v1/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' }, admin);
          if (result.response.status !== 204 && result.response.status !== 404) cleanupErrors.push(`DELETE discovered QA product ${product.sku} returned ${result.response.status}`);
        }
        const remaining = queryActiveQaProducts();
        if (remaining.products.length || remaining.images.length) {
          cleanupErrors.push(`Exact QA cleanup left ${remaining.products.length} active product(s) and ${remaining.images.length} image record(s)`);
        }
      } catch (error) {
        cleanupErrors.push(`Exact QA DB cleanup verification failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }
    for (const session of sessions) {
      try { await logout(session); } catch (error) { cleanupErrors.push(`Could not revoke a QA login session: ${error instanceof Error ? error.message : 'unknown error'}`); }
    }
    assert.deepEqual(cleanupErrors, [], `QA cleanup failures: ${cleanupErrors.join('; ')}`);
  });

  it('requires authentication for the product list', async () => {
    const result = await api('/api/v1/products?page=1&pageSize=2');
    assert.equal(result.response.status, 401);
    assert.equal(result.json?.error?.code, 'UNAUTHENTICATED');
  });

  it('creates, reads, updates, searches, filters, and paginates unique products', async () => {
    firstProduct = await createProduct(1);
    secondProduct = await createProduct(2);
    thirdProduct = await createProduct(3);

    const detail = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}`, {}, admin);
    assert.equal(detail.response.status, 200);
    assert.equal(String(detail.json.data.id), firstProduct.id);

    const query = new URLSearchParams({ q: testPrefix, page: '1', pageSize: '2', sortBy: 'sku', sortOrder: 'ASC' });
    const pageOne = await api(`/api/v1/products?${query}`, {}, admin);
    assert.equal(pageOne.response.status, 200);
    assert.equal(pageOne.json.meta.page, 1);
    assert.equal(pageOne.json.meta.pageSize, 2);
    assert.equal(pageOne.json.meta.totalItems, 3);
    assert.equal(pageOne.json.meta.totalPages, 2);
    assert.equal(pageOne.json.data.length, 2);

    query.set('page', '2');
    const pageTwo = await api(`/api/v1/products?${query}`, {}, admin);
    assert.equal(pageTwo.response.status, 200);
    assert.equal(pageTwo.json.meta.page, 2);
    assert.equal(pageTwo.json.data.length, 1);
    const pagedIds = [...pageOne.json.data, ...pageTwo.json.data].map((row: { id: string | number }) => String(row.id));
    assert.deepEqual(new Set(pagedIds), new Set([firstProduct.id, secondProduct.id, thirdProduct.id]));

    query.set('page', '1');
    query.set('categoryId', categoryId);
    query.set('status', 'ACTIVE');
    const filtered = await api(`/api/v1/products?${query}`, {}, admin);
    assert.equal(filtered.response.status, 200);
    assert.equal(filtered.json.meta.totalItems, 3);
    assert.ok(filtered.json.data.every((row: { categoryId: string | number; status: string }) => String(row.categoryId) === categoryId && row.status === 'ACTIVE'));

    const updatedName = `${firstProduct.name} updated`;
    const update = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}`, {
      method: 'PUT', body: JSON.stringify({ name: updatedName, status: 'INACTIVE' }),
    }, admin);
    assert.equal(update.response.status, 200, `Product update returned ${update.response.status} (${update.json?.error?.code ?? ''})`);
    assert.equal(update.json.data.name, updatedName);
    assert.equal(update.json.data.status, 'INACTIVE');

    const updatedRead = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}`, {}, admin);
    assert.equal(updatedRead.response.status, 200);
    assert.equal(updatedRead.json.data.name, updatedName);
  });

  it('rejects duplicate SKU and barcode without adding test records', async () => {
    assert.ok(firstProduct, 'CRUD test must create the reference product first');
    const duplicateSku = await api('/api/v1/products', {
      method: 'POST', body: JSON.stringify(productPayload(4, { sku: firstProduct.sku, barcode: `${testPrefix}-BAR-DUP-SKU` })),
    }, admin);
    if (duplicateSku.response.status === 201 && duplicateSku.json?.data?.id) createdProducts.push({ id: String(duplicateSku.json.data.id), sku: String(duplicateSku.json.data.sku) });
    assert.equal(duplicateSku.response.status, 409);
    assert.equal(duplicateSku.json?.error?.code, 'SKU_EXISTS');

    const duplicateBarcode = await api('/api/v1/products', {
      method: 'POST', body: JSON.stringify(productPayload(5, { sku: `${testPrefix}-DUP-BAR`, barcode: firstProduct.barcode })),
    }, admin);
    if (duplicateBarcode.response.status === 201 && duplicateBarcode.json?.data?.id) createdProducts.push({ id: String(duplicateBarcode.json.data.id), sku: String(duplicateBarcode.json.data.sku) });
    assert.equal(duplicateBarcode.response.status, 409);
    assert.equal(duplicateBarcode.json?.error?.code, 'BARCODE_EXISTS');
  });

  it('rejects invalid and unauthorized create requests', async () => {
    const invalid = await api('/api/v1/products', {
      method: 'POST', body: JSON.stringify({ sku: `${testPrefix}-INVALID`, barcode: `${testPrefix}-BAR-INVALID`, name: 'Invalid product', categoryId }),
    }, admin);
    if (invalid.response.status === 201 && invalid.json?.data?.id) createdProducts.push({ id: String(invalid.json.data.id), sku: String(invalid.json.data.sku) });
    assert.equal(invalid.response.status, 400);
    assert.equal(invalid.json?.error?.code, 'VALIDATION_ERROR');

    const denied = await api('/api/v1/products', { method: 'POST', body: JSON.stringify(productPayload(6)) }, stockStaff);
    if (denied.response.status === 201 && denied.json?.data?.id) createdProducts.push({ id: String(denied.json.data.id), sku: String(denied.json.data.sku) });
    assert.equal(denied.response.status, 403);
    assert.equal(denied.json?.error?.code, 'PERMISSION_DENIED');
  });

  it('scopes product balances to the STOCK_STAFF warehouse grants', async () => {
    assert.ok(firstProduct, 'CRUD test must create the product first');
    const allowed = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}/balances?warehouseId=${encodeURIComponent(permittedWarehouseId)}`, {}, stockStaff);
    assert.equal(allowed.response.status, 200);

    const denied = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}/balances?warehouseId=${encodeURIComponent(unpermittedWarehouseId)}`, {}, stockStaff);
    assert.equal(denied.response.status, 403);
    assert.equal(denied.json?.error?.code, 'WAREHOUSE_ACCESS_DENIED');
  });

  it('deletes an exact no-history test product', async () => {
    assert.ok(secondProduct, 'CRUD test must create the product first');
    const deleted = await api(`/api/v1/products/${encodeURIComponent(secondProduct.id)}`, { method: 'DELETE' }, admin);
    assert.equal(deleted.response.status, 204);
    const check = await api(`/api/v1/products/${encodeURIComponent(secondProduct.id)}`, {}, admin);
    assert.equal(check.response.status, 404);
    assert.equal(check.json?.error?.code, 'PRODUCT_NOT_FOUND');
    const index = createdProducts.findIndex((row) => row.id === secondProduct.id);
    if (index >= 0) createdProducts.splice(index, 1);
  });

  it('uploads, downloads, and deletes a private product image; rejects spoofed, unsupported, and oversized files', async () => {
    assert.ok(firstProduct, 'CRUD test must create the reference product first');
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#35a7ff' } }).png().toBuffer();
    const upload = async (bytes: Buffer, filename: string, mime: string) => {
      const form = new FormData();
      form.append('image', new Blob([bytes], { type: mime }), filename);
      return api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}/images`, { method: 'POST', body: form }, admin);
    };

    const uploaded = await upload(png, 'qa-product.png', 'image/png');
    assert.equal(uploaded.response.status, 201, `Valid image upload returned ${uploaded.response.status} (${uploaded.json?.error?.code ?? ''})`);
    const imageId = String(uploaded.json?.data?.id ?? '');
    assert.ok(imageId, 'Upload should return an image id');
    createdImages.push({ productId: firstProduct.id, imageId });
    assert.equal(uploaded.json.data.mimeType, 'image/png');
    assert.equal(uploaded.json.data.url, `/api/v1/products/${firstProduct.id}/images/${imageId}/download`);

    const download = await api(uploaded.json.data.url, {}, admin);
    assert.equal(download.response.status, 200);
    assert.match(download.response.headers.get('content-type') ?? '', /^image\/png\b/);
    assert.equal(download.response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(uploaded.json.data.sizeBytes, download.body!.length, 'Stored size must match the normalized downloaded image');
    const downloadedMetadata = await sharp(download.body!).metadata();
    assert.equal(downloadedMetadata.format, 'png');
    assert.equal(downloadedMetadata.width, 2);
    assert.equal(downloadedMetadata.height, 2);

    const spoofed = await upload(png, 'qa-spoof.jpg', 'image/jpeg');
    assert.equal(spoofed.response.status, 415);
    assert.equal(spoofed.json?.error?.code, 'IMAGE_CONTENT_INVALID');

    const unsupported = await upload(Buffer.from('%PDF-1.7'), 'qa-unsupported.pdf', 'application/pdf');
    assert.equal(unsupported.response.status, 415);
    assert.equal(unsupported.json?.error?.code, 'IMAGE_TYPE_NOT_ALLOWED');

    const oversized = await upload(Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]), 'qa-oversized.png', 'image/png');
    assert.equal(oversized.response.status, 413);
    assert.equal(oversized.json?.error?.code, 'IMAGE_TOO_LARGE');

    const removed = await api(`/api/v1/products/${encodeURIComponent(firstProduct.id)}/images/${encodeURIComponent(imageId)}`, { method: 'DELETE' }, admin);
    assert.equal(removed.response.status, 204);
    const missing = await api(uploaded.json.data.url, {}, admin);
    assert.equal(missing.response.status, 404);
    assert.equal(missing.json?.error?.code, 'IMAGE_NOT_FOUND');
    const index = createdImages.findIndex((image) => image.productId === firstProduct.id && image.imageId === imageId);
    if (index >= 0) createdImages.splice(index, 1);
  });
});
