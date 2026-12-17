import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decryptCustomerPhone,
  encryptCustomerPhone,
  getCustomerPhoneBlindIndex,
  normalizeThaiPhone,
} from '../../src/services/customer-crypto.service.js';

const encryptionKey = Buffer.alloc(32, 7).toString('base64');
const blindIndexKey = Buffer.alloc(32, 9).toString('base64');

test('normalizes common Thai phone formats to one canonical value', () => {
  assert.equal(normalizeThaiPhone('081-234-5678'), '66812345678');
  assert.equal(normalizeThaiPhone('+66 81 234 5678'), '66812345678');
  assert.equal(normalizeThaiPhone('0812345678'), '66812345678');
});

test('encrypts and decrypts a phone without exposing plaintext', () => {
  const encrypted = encryptCustomerPhone('081-234-5678', encryptionKey);
  assert.notEqual(encrypted, '081-234-5678');
  assert.equal(decryptCustomerPhone(encrypted, encryptionKey), '66812345678');
});

test('uses a fresh nonce and stable blind index for the same phone', () => {
  const first = encryptCustomerPhone('0812345678', encryptionKey);
  const second = encryptCustomerPhone('0812345678', encryptionKey);
  assert.notEqual(first, second);
  assert.equal(
    getCustomerPhoneBlindIndex('0812345678', blindIndexKey),
    getCustomerPhoneBlindIndex('+66812345678', blindIndexKey),
  );
});

test('rejects invalid key material', () => {
  assert.throws(() => encryptCustomerPhone('0812345678', 'short-key'), /32 bytes/i);
  assert.throws(() => getCustomerPhoneBlindIndex('0812345678', 'short-key'), /32 bytes/i);
});
