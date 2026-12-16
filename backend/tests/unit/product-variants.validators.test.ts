import test from 'node:test';
import assert from 'node:assert/strict';
import { productVariantSchema, productVariantBulkSchema } from '../../src/validators/product-variants.validators.js';

test('variant input accepts a default variant without color or size', () => {
  const result = productVariantSchema.safeParse({ sku: 'TS-DEFAULT', costPrice: '10.00', sellingPrice: '20.00' });
  assert.equal(result.success, true);
});

test('variant bulk input requires unique option combinations before persistence', () => {
  const result = productVariantBulkSchema.safeParse({ variants: [
    { sku: 'TS-RED-S', color: 'แดง', size: 'S' },
    { sku: 'TS-RED-S-2', color: 'แดง', size: 'S' },
  ] });
  assert.equal(result.success, false);
});
