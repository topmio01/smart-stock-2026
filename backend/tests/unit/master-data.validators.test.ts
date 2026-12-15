import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UniqueConstraintError } from 'sequelize';
import { mapMasterError } from '../../src/controllers/master-data.controller';
import { HttpError } from '../../src/middlewares/http-error';
import {
  locationCreateSchema,
  locationPatchSchema,
  masterBodySchema,
  masterListQuerySchema,
} from '../../src/validators/master-data.validators';

const validBodies = {
  categories: { code: 'CAT-QA', name: 'QA category' },
  brands: { code: 'BR-QA', name: 'QA brand' },
  suppliers: { code: 'SUP-QA', companyName: 'QA supplier' },
  units: { code: 'UNIT-QA', name: 'QA unit', abbreviation: 'qa' },
  warehouses: { code: 'WH-QA', name: 'QA warehouse' },
} as const;

describe('master-data request validators', () => {
  it('maps duplicate master identifiers, including warehouse-location conflicts, to 409', () => {
    for (const duplicate of [
      new UniqueConstraintError({ message: 'duplicate location code' }),
      Object.assign(new Error('duplicate location code'), { name: 'SequelizeUniqueConstraintError', parent: { code: 'ER_DUP_ENTRY' } }),
    ]) {
      let forwarded: unknown;
      mapMasterError(duplicate, (error) => { forwarded = error; });
      assert.ok(forwarded instanceof HttpError);
      assert.equal((forwarded as HttpError).status, 409);
      assert.equal((forwarded as HttpError).code, 'DUPLICATE_MASTER_IDENTIFIER');
    }
  });

  it('accepts each resource’s required create shape and leaves omitted status for the model default', () => {
    for (const [resource, body] of Object.entries(validBodies) as Array<[keyof typeof validBodies, Record<string, unknown>]>) {
      const parsed = masterBodySchema(resource).safeParse(body);
      assert.equal(parsed.success, true, `${resource} should accept its documented required fields`);
      if (parsed.success) assert.equal('status' in parsed.data, false, `${resource} should not synthesize status in the request layer`);
    }
  });

  it('requires identifiers and resource-specific required fields', () => {
    assert.equal(masterBodySchema('categories').safeParse({ name: 'Missing code' }).success, false);
    assert.equal(masterBodySchema('brands').safeParse({ code: 'BR-X' }).success, false);
    assert.equal(masterBodySchema('suppliers').safeParse({ code: 'SUP-X' }).success, false);
    assert.equal(masterBodySchema('suppliers').safeParse({ code: 'SUP-X', name: 'Alias accepted' }).success, true);
    assert.equal(masterBodySchema('units').safeParse({ code: 'UNIT-X', name: 'Unit' }).success, false);
    assert.equal(masterBodySchema('warehouses').safeParse({ code: 'WH-X' }).success, false);
  });

  it('rejects unknown fields instead of silently accepting misspellings', () => {
    assert.equal(masterBodySchema('categories').safeParse({ ...validBodies.categories, nam: 'typo' }).success, false);
    assert.equal(masterBodySchema('suppliers').safeParse({ ...validBodies.suppliers, emailAddress: 'qa@example.invalid' }).success, false);
    assert.equal(locationCreateSchema.safeParse({ code: 'A-01', parentId: '3' }).success, false);
  });

  it('accepts documented nullable fields and rejects invalid identifiers and email formats', () => {
    assert.equal(masterBodySchema('categories').safeParse({ ...validBodies.categories, description: null, parentId: null }).success, true);
    assert.equal(masterBodySchema('categories').safeParse({ ...validBodies.categories, parentId: '0' }).success, false);
    assert.equal(masterBodySchema('brands').safeParse({ ...validBodies.brands, logoKey: null }).success, true);
    assert.equal(masterBodySchema('suppliers').safeParse({ ...validBodies.suppliers, email: 'not-an-email', phone: null }).success, false);
    assert.equal(masterBodySchema('warehouses').safeParse({ ...validBodies.warehouses, address: null }).success, true);
  });

  it('enforces numeric ranges and decimal string format', () => {
    const validUnit = { ...validBodies.units, baseFactor: '1.25000000', decimalPlaces: 8 };
    assert.equal(masterBodySchema('units').safeParse(validUnit).success, true);
    assert.equal(masterBodySchema('units').safeParse({ ...validUnit, baseFactor: '1.123456789' }).success, false);
    assert.equal(masterBodySchema('units').safeParse({ ...validUnit, decimalPlaces: 9 }).success, false);
    assert.equal(masterBodySchema('suppliers').safeParse({ ...validBodies.suppliers, creditTermDays: 3650 }).success, true);
    assert.equal(masterBodySchema('suppliers').safeParse({ ...validBodies.suppliers, creditTermDays: 3651 }).success, false);
    assert.equal(masterBodySchema('suppliers').safeParse({ ...validBodies.suppliers, creditTermDays: 1.5 }).success, false);
  });

  it('requires non-empty partial updates and accepts valid status-only updates', () => {
    for (const resource of Object.keys(validBodies) as Array<keyof typeof validBodies>) {
      assert.equal(masterBodySchema(resource, true).safeParse({}).success, false, `${resource} empty patch must fail`);
      assert.equal(masterBodySchema(resource, true).safeParse({ status: 'INACTIVE' }).success, true, `${resource} status patch should pass`);
      assert.equal(masterBodySchema(resource, true).safeParse({ status: 'ARCHIVED' }).success, false, `${resource} invalid status should fail`);
    }
    assert.equal(locationPatchSchema.safeParse({}).success, false);
    assert.equal(locationPatchSchema.safeParse({ zone: 'A' }).success, true);
  });

  it('coerces page numbers, supplies query defaults, and validates sort fields and directions', () => {
    const defaults = masterListQuerySchema('categories').parse({});
    assert.equal(defaults.page, 1);
    assert.equal(defaults.pageSize, 20);
    assert.equal(masterListQuerySchema('categories').safeParse({ page: '0' }).success, false);
    assert.equal(masterListQuerySchema('categories').safeParse({ pageSize: '101' }).success, false);
    assert.equal(masterListQuerySchema('categories').safeParse({ sort: 'name:asc' }).success, true);
    assert.equal(masterListQuerySchema('categories').safeParse({ sort: 'unknown:asc' }).success, false);
    assert.equal(masterListQuerySchema('categories').safeParse({ sort: 'name:sideways' }).success, false);
  });

  it('validates warehouse location create and patch fields', () => {
    const location = { code: 'A-01-01', zone: 'A', rack: '01', shelf: '01', bin: '01', status: 'ACTIVE' };
    assert.equal(locationCreateSchema.safeParse(location).success, true);
    assert.equal(locationCreateSchema.safeParse({ ...location, status: 'ARCHIVED' }).success, false);
    assert.equal(locationCreateSchema.safeParse({ ...location, code: ' '.repeat(65) }).success, false);
    assert.equal(locationPatchSchema.safeParse({ bin: null }).success, true);
  });
});
