import { z } from 'zod';

export const idParamSchema = z.object({ id: z.string().regex(/^[1-9]\d*$/, 'ID must be a positive integer string') });
export const warehouseIdParamSchema = z.object({ warehouseId: z.string().regex(/^[1-9]\d*$/, 'ID must be a positive integer string') });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  sort: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]*:(asc|desc)$/).optional(),
});

export const decimalStringSchema = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/, 'Must be a non-negative decimal with up to 4 fractional digits');

