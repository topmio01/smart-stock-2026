import test from 'node:test';
import assert from 'node:assert/strict';

test('ProductVariant exposes the SKU and option fields used by stock dimensions', async () => {
  const { ProductVariant } = await import('../../src/models/index.js');
  const attributes = ProductVariant.getAttributes();

  assert.equal(attributes.productId.allowNull, false);
  assert.equal(attributes.sku.allowNull, false);
  assert.equal(attributes.color.allowNull, true);
  assert.equal(attributes.size.allowNull, true);
  assert.equal(attributes.costPrice.allowNull, true);
  assert.equal(attributes.sellingPrice.allowNull, true);
  assert.equal(attributes.quantityOnHand, undefined);
});
