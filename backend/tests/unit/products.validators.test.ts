import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { productPatchSchema, productSchema } from '../../src/validators/products.validators';

describe('product request validation', () => {
  it('requires identifiers, master links, and a selectable unit for creation', () => {
    assert.equal(productSchema.safeParse({ sku: 'A-1', name: 'Item', categoryId: '2', unitId: '1' }).success, true);
    assert.equal(productSchema.safeParse({ sku: 'A-1', name: 'Item', categoryId: '2' }).success, false);
    assert.equal(productSchema.safeParse({ sku: ' ', name: 'Item', categoryId: '2', unit: 'EA' }).success, false);
  });

  it('keeps exact decimal inputs as strings and rejects malformed decimals', () => {
    assert.equal(productSchema.safeParse({ sku: 'A-1', name: 'Item', categoryId: '2', unit: 'EA', costPrice: '0.0100' }).success, true);
    assert.equal(productSchema.safeParse({ sku: 'A-1', name: 'Item', categoryId: '2', unit: 'EA', costPrice: 0.01 }).success, false);
    assert.equal(productSchema.safeParse({ sku: 'A-1', name: 'Item', categoryId: '2', unit: 'EA', costPrice: '1e3' }).success, false);
  });

  it('rejects empty updates and fields outside the product contract', () => {
    assert.equal(productPatchSchema.safeParse({}).success, false);
    assert.equal(productPatchSchema.safeParse({ status: 'INACTIVE' }).success, true);
    assert.equal(productPatchSchema.safeParse({ role: 'ADMIN' }).success, false);
  });
});
