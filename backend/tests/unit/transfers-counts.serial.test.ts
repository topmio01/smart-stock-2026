import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countSerialRules } from '../../src/services/transfers-counts.service';

const inStock = { productId: '10', status: 'IN_STOCK', warehouseId: '2', locationId: '7', lotId: '12' };

describe('serial stock-count invariants', () => {
  it('rejects serials that are foreign, in transit, or lost when creating a count', () => {
    assert.throws(() => countSerialRules.serialCountSnapshot({ ...inStock, warehouseId: '3' }, '10', '2'), { code: 'INVALID_SERIAL' });
    assert.throws(() => countSerialRules.serialCountSnapshot({ ...inStock, status: 'IN_TRANSIT', warehouseId: '' }, '10', '2'), { code: 'INVALID_SERIAL' });
    assert.throws(() => countSerialRules.serialCountSnapshot({ ...inStock, status: 'LOST', warehouseId: '' }, '10', '2'), { code: 'INVALID_SERIAL' });
  });

  it('requires the requested location and lot to match the in-stock serial exactly', () => {
    assert.deepEqual(countSerialRules.serialCountSnapshot(inStock, '10', '2'), { locationId: '7', lotId: '12' });
    assert.throws(() => countSerialRules.serialCountSnapshot(inStock, '10', '2', '8'), { code: 'SERIAL_LOCATION_MISMATCH' });
    assert.throws(() => countSerialRules.serialCountSnapshot(inStock, '10', '2', undefined, '13'), { code: 'SERIAL_LOT_MISMATCH' });
    assert.throws(() => countSerialRules.serialCountSnapshot(inStock, '11', '2'), { code: 'INVALID_SERIAL' });
  });

  it('allows same-warehouse serial counts of zero or one and rejects resurrection', () => {
    countSerialRules.assertSerialCountCurrent(inStock, '2', '7', '12');
    assert.equal(countSerialRules.serialCountDelta('0.0000', '1.0000'), -10_000n);
    assert.equal(countSerialRules.serialCountDelta('1.0000', '1.0000'), 0n);
    assert.throws(() => countSerialRules.serialCountDelta('1.0000', '0.0000'), { code: 'SERIAL_COUNT_INVALID' });
    assert.throws(() => countSerialRules.serialCountQuantity('2.0000'), { code: 'SERIAL_COUNT_INVALID' });
  });

  it('rechecks count-approval warehouse, status, location, and lot before applying a count', () => {
    assert.throws(() => countSerialRules.assertSerialCountCurrent({ ...inStock, warehouseId: '3' }, '2', '7', '12'), { code: 'SERIAL_LOCATION_CHANGED' });
    assert.throws(() => countSerialRules.assertSerialCountCurrent({ ...inStock, status: 'IN_TRANSIT' }, '2', '7', '12'), { code: 'SERIAL_LOCATION_CHANGED' });
    assert.throws(() => countSerialRules.assertSerialCountCurrent({ ...inStock, status: 'LOST' }, '2', '7', '12'), { code: 'SERIAL_LOCATION_CHANGED' });
    assert.throws(() => countSerialRules.assertSerialCountCurrent({ ...inStock, locationId: '8' }, '2', '7', '12'), { code: 'SERIAL_LOCATION_CHANGED' });
    assert.throws(() => countSerialRules.assertSerialCountCurrent({ ...inStock, lotId: '13' }, '2', '7', '12'), { code: 'SERIAL_LOCATION_CHANGED' });
    countSerialRules.assertSerialCountCurrent(inStock, '2', '7', '12');
  });

  it('queries the complete unique balance dimension, normalizing nullable keys to null', () => {
    assert.deepEqual(countSerialRules.balanceDimensions({ productId: '10', warehouseId: '2', locationId: null, lotId: undefined, serialId: '21' }), {
      productId: '10', warehouseId: '2', locationId: null, lotId: null, serialId: '21',
    });
  });
});
