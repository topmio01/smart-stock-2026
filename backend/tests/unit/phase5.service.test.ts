import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { notificationCreatedAtColumn, scopedInventoryLotIds } from '../../src/services/phase5.service';

describe('Phase 5 inventory lot report scope', () => {
  it('filters lots to products in the requested category and removes nulls/duplicates', () => {
    const lotIds = scopedInventoryLotIds([
      { lotId: '11', productId: '1' },
      { lotId: '12', productId: '2' },
      { lotId: '11', productId: '1' },
      { lotId: null, productId: '1' },
      { lotId: '13', productId: '3' },
    ], new Set(['1', '3']));

    assert.deepEqual(lotIds, ['11', '13']);
  });

  it('intersects an explicit product filter with the category product set', () => {
    const balances = [
      { lotId: '21', productId: '2' },
      { lotId: '22', productId: '3' },
    ];

    assert.deepEqual(scopedInventoryLotIds(balances, new Set(['2']), '2'), ['21']);
    assert.deepEqual(scopedInventoryLotIds(balances, new Set(['2']), '3'), []);
  });
});

describe('Phase 5 notification ordering', () => {
  it('uses the physical timestamp column configured for generic Sequelize models', () => {
    assert.equal(notificationCreatedAtColumn, 'created_at');
  });
});
