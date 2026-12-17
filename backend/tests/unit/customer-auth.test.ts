import assert from 'node:assert/strict';
import test from 'node:test';

import { customerLoginSchema, customerRegisterSchema } from '../../src/validators/customer-auth.validators.js';
import { isWeakCustomerPin } from '../../src/services/customer-auth.service.js';

test('accepts a six digit PIN registration payload', () => {
  const result = customerRegisterSchema.safeParse({ phone: '0812345678', pin: '246813', confirmPin: '246813', privacyConsent: true });
  assert.equal(result.success, true);
});

test('rejects mismatched confirmation and missing privacy consent', () => {
  const result = customerRegisterSchema.safeParse({ phone: '0812345678', pin: '246813', confirmPin: '246814', privacyConsent: false });
  assert.equal(result.success, false);
});

test('accepts only phone and six digit PIN for login', () => {
  assert.equal(customerLoginSchema.safeParse({ phone: '0812345678', pin: '246813' }).success, true);
  assert.equal(customerLoginSchema.safeParse({ phone: '0812345678', pin: '12345' }).success, false);
});

test('rejects common easy PINs', () => {
  assert.equal(isWeakCustomerPin('123456'), true);
  assert.equal(isWeakCustomerPin('111111'), true);
  assert.equal(isWeakCustomerPin('246813'), false);
});
