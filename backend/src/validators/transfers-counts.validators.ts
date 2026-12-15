import { z } from 'zod';

const id = z.string().regex(/^[1-9]\d*$/);
const decimal = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/);
const positiveQuantity = decimal.refine((value) => /[1-9]/.test(value), 'Quantity must be greater than zero');
const nullableId = id.nullable().optional();
const transferLine = z.object({
  productId: id, sourceLocationId: nullableId, quantity: positiveQuantity, lotId: nullableId,
  serialIds: z.array(id).max(500).optional(), remark: z.string().max(500).nullable().optional(),
}).strict();
const countLine = z.object({
  productId: id, locationId: nullableId, lotId: nullableId, serialId: nullableId,
  countedQuantity: decimal, reason: z.string().trim().max(500).nullable().optional(),
}).strict();

const transferFields = {
  sourceWarehouseId: id, destinationWarehouseId: id,
  transactionAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  items: z.array(transferLine).min(1).max(500),
};
export const transferCreateSchema = z.object(transferFields).strict().superRefine((value, context) => {
  if (value.sourceWarehouseId === value.destinationWarehouseId) context.addIssue({ code: 'custom', path: ['destinationWarehouseId'], message: 'Source and destination warehouses must differ' });
  const serials = new Set<string>();
  value.items.forEach((item, itemIndex) => item.serialIds?.forEach((serialId) => {
    if (serials.has(serialId)) context.addIssue({ code: 'custom', path: ['items', itemIndex, 'serialIds'], message: 'A serial may appear only once per transfer' });
    serials.add(serialId);
  }));
});

export const transferPatchSchema = z.object({
  version: z.number().int().min(1), sourceWarehouseId: id.optional(), destinationWarehouseId: id.optional(),
  transactionAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  items: z.array(transferLine).min(1).max(500).optional(),
}).strict().superRefine((value, context) => {
  if (value.sourceWarehouseId && value.destinationWarehouseId && value.sourceWarehouseId === value.destinationWarehouseId) context.addIssue({ code: 'custom', path: ['destinationWarehouseId'], message: 'Source and destination warehouses must differ' });
}).refine((value) => Object.keys(value).some((key) => key !== 'version'), 'At least one field besides version is required');

export const transferReceiveSchema = z.object({
  version: z.number().int().min(1),
  items: z.array(z.object({ itemId: id, receivedQuantity: positiveQuantity, destinationLocationId: nullableId }).strict()).min(1).max(500),
}).strict();

export const countCreateSchema = z.object({
  warehouseId: id, snapshotAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  filters: z.object({ categoryId: id.optional(), locationIds: z.array(id).max(1000).optional() }).strict().optional(),
  lines: z.array(countLine).min(1).max(5000),
}).strict();

export const countPatchSchema = z.object({
  version: z.number().int().min(1), remark: z.string().max(10000).nullable().optional(),
  lines: z.array(z.object({ itemId: id, countedQuantity: decimal, reason: z.string().trim().max(500).nullable().optional() }).strict()).min(1).max(5000).optional(),
}).strict().refine((value) => Object.keys(value).some((key) => key !== 'version'), 'At least one field besides version is required');

export const lifecycleSchema = z.object({ version: z.number().int().min(1) }).strict();
export const rejectLifecycleSchema = z.object({ version: z.number().int().min(1), reason: z.string().trim().min(1).max(500) }).strict();
export const cancelLifecycleSchema = z.object({ version: z.number().int().min(1), reason: z.string().trim().min(1).max(500) }).strict();
