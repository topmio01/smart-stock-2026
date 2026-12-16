import { z } from 'zod';

const optionalDecimal = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/).optional();
const productFields = z.object({
  sku: z.string().trim().min(1).max(64), barcode: z.string().trim().max(128).nullable().optional(),
  name: z.string().trim().min(1).max(200), description: z.string().max(10000).nullable().optional(),
  categoryId: z.coerce.number().int().positive(), brandId: z.coerce.number().int().positive().nullable().optional(),
  supplierId: z.coerce.number().int().positive().nullable().optional(), supplierIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
  unit: z.string().trim().min(1).max(24).optional(), unitId: z.coerce.number().int().positive().optional(), costPrice: optionalDecimal, sellingPrice: optionalDecimal,
  minimumStock: optionalDecimal, maximumStock: optionalDecimal.nullable(), reorderPoint: optionalDecimal,
  trackingType: z.enum(['NORMAL', 'LOT', 'SERIAL']).optional(), status: z.enum(['ACTIVE', 'INACTIVE', 'DISCONTINUED']).optional(),
  options: z.object({ colors: z.array(z.string().trim().min(1).max(80)).max(30).optional(), sizes: z.array(z.string().trim().min(1).max(80)).max(30).optional() }).nullable().optional(),
  variants: z.array(z.object({ sku: z.string().trim().min(1).max(64), color: z.string().trim().min(1).max(80).nullable().optional(), size: z.string().trim().min(1).max(80).nullable().optional(), costPrice: optionalDecimal.nullable().optional(), sellingPrice: optionalDecimal.nullable().optional() }).strict()).max(900).optional(),
}).strict();
export const productSchema = productFields.refine((value) => Boolean(value.unit || value.unitId), { message: 'A unit or unitId is required', path: ['unit'] });
export const productPatchSchema = productFields.partial().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const productListSchema = z.object({ page: z.coerce.number().int().positive().default(1), pageSize: z.coerce.number().int().positive().max(100).optional(), limit: z.coerce.number().int().positive().max(100).optional(), q: z.string().trim().max(200).optional(), categoryId: z.coerce.number().int().positive().optional(), brandId: z.coerce.number().int().positive().optional(), status: z.enum(['ACTIVE', 'INACTIVE', 'DISCONTINUED']).optional(), sortBy: z.string().optional(), sortOrder: z.enum(['ASC', 'DESC']).optional() });
