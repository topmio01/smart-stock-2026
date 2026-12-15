import { z } from 'zod';

const status = z.enum(['ACTIVE', 'INACTIVE']);
const nullableId = z.string().regex(/^[1-9]\d*$/).nullable().optional();
const common = {
  categories: z.object({ code: z.string().trim().min(1).max(48), name: z.string().trim().min(1).max(160), description: z.string().max(10000).nullable().optional(), parentId: nullableId, status: status.optional() }).strict(),
  brands: z.object({ code: z.string().trim().min(1).max(48), name: z.string().trim().min(1).max(160), logoKey: z.string().max(1024).nullable().optional(), status: status.optional() }).strict(),
  suppliers: z.object({ code: z.string().trim().min(1).max(48), companyName: z.string().trim().min(1).max(200).optional(), name: z.string().trim().min(1).max(200).optional(), contactPerson: z.string().max(160).nullable().optional(), phone: z.string().max(40).nullable().optional(), email: z.string().email().max(254).nullable().optional(), address: z.string().max(10000).nullable().optional(), taxId: z.string().max(40).nullable().optional(), creditTermDays: z.number().int().min(0).max(3650).optional(), remark: z.string().max(10000).nullable().optional(), status: status.optional() }).strict(),
  units: z.object({ code: z.string().trim().min(1).max(24), name: z.string().trim().min(1).max(80), baseFactor: z.string().regex(/^(0|[1-9]\d*)(\.\d{1,8})?$/).optional(), abbreviation: z.string().trim().min(1).max(24), decimalPlaces: z.number().int().min(0).max(8).optional(), status: status.optional() }).strict(),
  warehouses: z.object({ code: z.string().trim().min(1).max(32), name: z.string().trim().min(1).max(160), address: z.string().max(10000).nullable().optional(), contactPerson: z.string().max(160).nullable().optional(), phone: z.string().max(40).nullable().optional(), status: status.optional() }).strict(),
};

export type MasterResource = keyof typeof common;

function nonEmptyUpdate<T extends z.ZodType>(schema: T) {
  return schema.refine((value) => Boolean(value && typeof value === 'object' && Object.keys(value).length > 0), 'At least one supported field is required');
}

export function masterBodySchema(resource: MasterResource, partial = false) {
  if (resource === 'suppliers') {
    const supplier = partial ? common.suppliers.partial() : common.suppliers;
    if (partial) return nonEmptyUpdate(supplier);
    return supplier.superRefine((value, context) => {
      if (!value.companyName && !value.name) context.addIssue({ code: 'custom', path: ['companyName'], message: 'companyName or name is required' });
    });
  }
  switch (resource) {
    case 'categories': return partial ? nonEmptyUpdate(common.categories.partial()) : common.categories;
    case 'brands': return partial ? nonEmptyUpdate(common.brands.partial()) : common.brands;
    case 'units': return partial ? nonEmptyUpdate(common.units.partial()) : common.units;
    case 'warehouses': return partial ? nonEmptyUpdate(common.warehouses.partial()) : common.warehouses;
  }
}

const sortFields: Record<MasterResource, string[]> = {
  categories: ['code', 'name', 'status'], brands: ['code', 'name', 'status'], suppliers: ['code', 'companyName', 'name', 'status', 'creditTermDays'],
  units: ['code', 'name', 'abbreviation', 'status'], warehouses: ['code', 'name', 'status'],
};

export function masterListQuerySchema(resource: MasterResource) {
  return z.object({
    q: z.string().trim().max(200).optional(), status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.string().regex(/^[A-Za-z][A-Za-z0-9]*:(asc|desc)$/i).optional(),
  }).strict().superRefine((value, context) => {
    if (!value.sort) return;
    const [field] = value.sort.split(':');
    if (!sortFields[resource].includes(field!)) context.addIssue({ code: 'custom', path: ['sort'], message: `Unsupported sort field for ${resource}` });
  });
}

const locationFields = z.object({
  code: z.string().trim().min(1).max(64), zone: z.string().max(32).nullable().optional(), rack: z.string().max(32).nullable().optional(),
  shelf: z.string().max(32).nullable().optional(), bin: z.string().max(32).nullable().optional(), status: status.optional(),
}).strict();

export const locationCreateSchema = locationFields;
export const locationPatchSchema = nonEmptyUpdate(locationFields.partial());
