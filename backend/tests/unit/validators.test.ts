import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loginSchema, refreshSchema } from '../../src/validators/auth.validators';
import { decimalStringSchema, idParamSchema, paginationQuerySchema } from '../../src/validators/common.validators';

describe('authentication request validators', () => {
  it('trims a valid login email and preserves the password', () => {
    assert.deepEqual(loginSchema.parse({ email: ' staff@example.com ', password: 'correct horse' }), {
      email: 'staff@example.com',
      password: 'correct horse',
    });
  });

  it('rejects invalid email and empty password', () => {
    assert.equal(loginSchema.safeParse({ email: 'not-an-email', password: 'x' }).success, false);
    assert.equal(loginSchema.safeParse({ email: 'staff@example.com', password: '' }).success, false);
  });

  it('accepts the documented empty refresh request body', () => {
    assert.deepEqual(refreshSchema.parse({}), {});
  });
});

describe('shared query and decimal validators', () => {
  it('requires a positive decimal ID string', () => {
    assert.equal(idParamSchema.safeParse({ id: '17' }).success, true);
    assert.equal(idParamSchema.safeParse({ id: '0' }).success, false);
  });

  it('uses the documented page and pageSize fields and pageSize default', () => {
    const defaults = paginationQuerySchema.parse({});
    assert.equal(defaults.page, 1);
    assert.equal(defaults.pageSize, 20);

    const requested = paginationQuerySchema.parse({ page: '2', pageSize: '50' });
    assert.equal(requested.page, 2);
    assert.equal(requested.pageSize, 50);
  });

  it('accepts decimal strings without converting them to floating point', () => {
    assert.equal(decimalStringSchema.safeParse('4.00').success, true);
    assert.equal(decimalStringSchema.safeParse('25000.12').success, true);
  });

  it('rejects numeric JSON values, signs, and exponent notation for exact decimals', () => {
    assert.equal(decimalStringSchema.safeParse(4).success, false);
    assert.equal(decimalStringSchema.safeParse('-1.000000').success, false);
    assert.equal(decimalStringSchema.safeParse('1e3').success, false);
  });
});
