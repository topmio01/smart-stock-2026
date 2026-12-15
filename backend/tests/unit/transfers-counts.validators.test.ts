import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cancelLifecycleSchema,
  countCreateSchema,
  countPatchSchema,
  lifecycleSchema,
  rejectLifecycleSchema,
  transferCreateSchema,
  transferPatchSchema,
  transferReceiveSchema,
} from '../../src/validators/transfers-counts.validators';
import { runIdempotent } from '../../src/services/inventory.service';

const transferBody = {
  sourceWarehouseId: '1',
  destinationWarehouseId: '2',
  items: [{ productId: '10', quantity: '2.5000' }],
};

describe('transfer and count request validators', () => {
  it('rejects same-warehouse transfers and missing or empty transfer lines', () => {
    assert.equal(transferCreateSchema.safeParse({ ...transferBody, destinationWarehouseId: '1' }).success, false);
    assert.equal(transferCreateSchema.safeParse({ sourceWarehouseId: '1', destinationWarehouseId: '2' }).success, false);
    assert.equal(transferCreateSchema.safeParse({ ...transferBody, items: [] }).success, false);
    assert.equal(transferPatchSchema.safeParse({ version: 1, sourceWarehouseId: '1', destinationWarehouseId: '1' }).success, false);
    assert.equal(transferPatchSchema.safeParse({ version: 1 }).success, false);
  });

  it('requires positive decimal transfer quantities with at most four decimal places', () => {
    assert.equal(transferCreateSchema.safeParse(transferBody).success, true);
    for (const quantity of ['0', '0.0000', '-1', '1.00000', '01.2', 1]) {
      assert.equal(transferCreateSchema.safeParse({ ...transferBody, items: [{ productId: '10', quantity }] }).success, false, `quantity ${String(quantity)} should be rejected`);
    }
  });

  it('accepts lot and serial identifiers but rejects malformed or duplicated serial entries', () => {
    const tracked = { ...transferBody, items: [{ productId: '10', quantity: '1', lotId: '12', serialIds: ['21', '22'] }] };
    assert.equal(transferCreateSchema.safeParse(tracked).success, true);
    const duplicate = { ...transferBody, items: [{ productId: '10', quantity: '1', serialIds: ['21'] }, { productId: '11', quantity: '1', serialIds: ['21'] }] };
    assert.equal(transferCreateSchema.safeParse(duplicate).success, false);
    assert.equal(transferCreateSchema.safeParse({ ...transferBody, items: [{ productId: '10', quantity: '1', lotId: '0' }] }).success, false);
    assert.equal(transferCreateSchema.safeParse({ ...transferBody, items: [{ productId: '10', quantity: '1', serialIds: ['bad-id'] }] }).success, false);
    assert.equal(transferCreateSchema.safeParse({ ...transferBody, items: [{ productId: '10', quantity: '1', unknown: true }] }).success, false);
  });

  it('validates receipt item IDs, positive quantities, destination location, and version', () => {
    const receipt = { version: 2, items: [{ itemId: '44', receivedQuantity: '1.0000', destinationLocationId: null }] };
    assert.equal(transferReceiveSchema.safeParse(receipt).success, true);
    assert.equal(transferReceiveSchema.safeParse({ ...receipt, version: 0 }).success, false);
    assert.equal(transferReceiveSchema.safeParse({ ...receipt, items: [] }).success, false);
    assert.equal(transferReceiveSchema.safeParse({ ...receipt, items: [{ itemId: '44', receivedQuantity: '0' }] }).success, false);
    assert.equal(transferReceiveSchema.safeParse({ ...receipt, items: [{ itemId: '44', receivedQuantity: '1', extra: 1 }] }).success, false);
  });

  it('requires count warehouse and lines, accepts zero counts, and validates tracking fields', () => {
    const count = { warehouseId: '2', lines: [{ productId: '10', countedQuantity: '0.0000', locationId: null, lotId: '12', serialId: null }] };
    assert.equal(countCreateSchema.safeParse(count).success, true);
    assert.equal(countCreateSchema.safeParse({ warehouseId: '2', lines: [] }).success, false);
    assert.equal(countCreateSchema.safeParse({ ...count, warehouseId: '0' }).success, false);
    assert.equal(countCreateSchema.safeParse({ ...count, lines: [{ productId: '10', countedQuantity: '-1' }] }).success, false);
    assert.equal(countCreateSchema.safeParse({ ...count, lines: [{ productId: '10', countedQuantity: '1.12345' }] }).success, false);
    assert.equal(countCreateSchema.safeParse({ ...count, filters: { locationIds: ['1', '2'] } }).success, true);
    assert.equal(countCreateSchema.safeParse({ ...count, filters: { unexpected: true } }).success, false);
  });

  it('requires a version and a real patch field; checks patch line shape', () => {
    assert.equal(countPatchSchema.safeParse({ version: 1 }).success, false);
    assert.equal(countPatchSchema.safeParse({ version: 0, remark: 'count note' }).success, false);
    assert.equal(countPatchSchema.safeParse({ version: 1, remark: 'count note' }).success, true);
    assert.equal(countPatchSchema.safeParse({ version: 1, lines: [{ itemId: '7', countedQuantity: '0' }] }).success, true);
    assert.equal(countPatchSchema.safeParse({ version: 1, lines: [{ itemId: '7', countedQuantity: '0', extra: true }] }).success, false);
  });

  it('validates versioned submit/reject/cancel payloads and idempotency-key format before DB access', async () => {
    assert.equal(lifecycleSchema.safeParse({ version: 1 }).success, true);
    assert.equal(lifecycleSchema.safeParse({ version: 0 }).success, false);
    assert.equal(rejectLifecycleSchema.safeParse({ version: 1, reason: 'wrong item' }).success, true);
    assert.equal(rejectLifecycleSchema.safeParse({ version: 1, reason: '  ' }).success, false);
    assert.equal(cancelLifecycleSchema.safeParse({ version: 1, reason: 'duplicate request' }).success, true);
    assert.equal(cancelLifecycleSchema.safeParse({ version: 1 }).success, false);

    for (const key of [undefined, '', 'short', 'invalid key', 'x'.repeat(129)]) {
      await assert.rejects(runIdempotent('QA:unit', '1', key, {}, async () => ({ status: 200, body: {} })), { code: 'IDEMPOTENCY_KEY_REQUIRED' });
    }
  });
});
