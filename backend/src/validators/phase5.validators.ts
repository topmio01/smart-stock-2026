import { z } from 'zod';

const id = z.string().regex(/^[1-9]\d*$/);
const range = {
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  warehouseId: id.optional(),
  categoryId: id.optional(),
  productId: id.optional(),
  supplierId: id.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const dashboardQuerySchema = z.object({ ...range, groupBy: z.enum(['day', 'month']).optional() }).strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, { message: 'from must be before or equal to to', path: ['to'] });

export const reportQuerySchema = z.object({ ...range, format: z.enum(['csv', 'xlsx', 'pdf']).optional() }).strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, { message: 'from must be before or equal to to', path: ['to'] });

export const notificationQuerySchema = z.object({
  read: z.enum(['true', 'false']).optional(),
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export const notificationIdSchema = z.object({ id });
