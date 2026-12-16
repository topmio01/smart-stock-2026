import { z } from 'zod';

const id = z.string().regex(/^[1-9]\d*$/);
const quantity = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/).refine((value) => /[1-9]/.test(value), 'Quantity must be greater than zero');
const cost = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/);
const nullableId = id.nullable().optional();
const lotInput = z.object({ lotNumber: z.string().trim().min(1).max(100), manufacturedOn: z.string().date().nullable().optional(), expiresOn: z.string().date().nullable().optional() }).strict().refine((lot) => !lot.manufacturedOn || !lot.expiresOn || lot.manufacturedOn <= lot.expiresOn, { message: 'Manufacture date must not be after expiry date', path: ['expiresOn'] });
const commonLine = z.object({ productId: id, variantId: nullableId, locationId: nullableId, quantity, remark: z.string().max(500).nullable().optional() });
const stockInLine = commonLine.extend({ unitCost: cost, lot: lotInput.optional(), serialNumbers: z.array(z.string().trim().min(1).max(160)).max(500).optional() }).strict();
const stockOutLine = commonLine.extend({ lotId: nullableId, serialIds: z.array(id).max(500).optional() }).strict();

export const stockInCreateSchema = z.object({
  warehouseId: id, supplierId: nullableId, reason: z.enum(['SUPPLIER_RECEIPT', 'CUSTOMER_RETURN', 'OPENING', 'OPENING_BALANCE']), referenceNo: z.string().max(100).nullable().optional(),
  transactionAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  items: z.array(stockInLine).min(1).max(500),
}).strict().superRefine((value, context) => {
  if (value.reason === 'SUPPLIER_RECEIPT' && !value.supplierId) context.addIssue({ code: 'custom', path: ['supplierId'], message: 'Supplier is required for supplier receipts' });
  const seen = new Set<string>();
  value.items.forEach((item, itemIndex) => item.serialNumbers?.forEach((serial) => {
    const compound = `${item.productId}:${serial.trim().toLocaleLowerCase()}`;
    if (seen.has(compound)) context.addIssue({ code: 'custom', path: ['items', itemIndex, 'serialNumbers'], message: 'Serial numbers must be unique per product in this document' });
    seen.add(compound);
  }));
});

export const stockOutCreateSchema = z.object({
  warehouseId: id, reason: z.enum(['SALE', 'INTERNAL_USE', 'RETURN_TO_SUPPLIER', 'DAMAGED', 'LOST', 'SAMPLE']),
  recipient: z.string().max(160).nullable().optional(), referenceNo: z.string().max(100).nullable().optional(),
  transactionAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  items: z.array(stockOutLine).min(1).max(500),
}).strict().superRefine((value, context) => {
  const seen = new Set<string>();
  value.items.forEach((item, itemIndex) => item.serialIds?.forEach((serialId) => {
    const compound = `${item.productId}:${serialId}`;
    if (seen.has(compound)) context.addIssue({ code: 'custom', path: ['items', itemIndex, 'serialIds'], message: 'A serial may appear only once per product in a document' });
    seen.add(compound);
  }));
});

const stockInPatchBase = z.object({
  version: z.number().int().min(1), warehouseId: id.optional(), supplierId: nullableId, reason: z.enum(['SUPPLIER_RECEIPT', 'CUSTOMER_RETURN', 'OPENING', 'OPENING_BALANCE']).optional(),
  referenceNo: z.string().max(100).nullable().optional(), transactionAt: z.string().datetime({ offset: true }).optional(), remark: z.string().max(10000).nullable().optional(),
  items: z.array(stockInLine).min(1).max(500).optional(),
}).strict();

export const stockInPatchSchema = stockInPatchBase.superRefine((value, context) => {
  if (value.reason === 'SUPPLIER_RECEIPT' && value.supplierId === null) context.addIssue({ code: 'custom', path: ['supplierId'], message: 'Supplier is required for supplier receipts' });
  const seen = new Set<string>();
  value.items?.forEach((item, itemIndex) => item.serialNumbers?.forEach((serial) => {
    const compound = `${item.productId}:${serial.trim().toLocaleLowerCase()}`;
    if (seen.has(compound)) context.addIssue({ code: 'custom', path: ['items', itemIndex, 'serialNumbers'], message: 'Serial numbers must be unique per product in this document' });
    seen.add(compound);
  }));
}).refine((value) => Object.keys(value).some((key) => key !== 'version'), 'At least one field besides version is required');

export const stockOutPatchSchema = z.object({
  version: z.number().int().min(1), warehouseId: id.optional(), reason: z.enum(['SALE', 'INTERNAL_USE', 'RETURN_TO_SUPPLIER', 'DAMAGED', 'LOST', 'SAMPLE']).optional(),
  recipient: z.string().max(160).nullable().optional(), referenceNo: z.string().max(100).nullable().optional(), transactionAt: z.string().datetime({ offset: true }).optional(),
  remark: z.string().max(10000).nullable().optional(), items: z.array(stockOutLine).min(1).max(500).optional(),
}).strict().superRefine((value, context) => {
  const seen = new Set<string>();
  value.items?.forEach((item, itemIndex) => item.serialIds?.forEach((serialId) => {
    const compound = `${item.productId}:${serialId}`;
    if (seen.has(compound)) context.addIssue({ code: 'custom', path: ['items', itemIndex, 'serialIds'], message: 'A serial may appear only once per product in a document' });
    seen.add(compound);
  }));
}).refine((value) => Object.keys(value).some((key) => key !== 'version'), 'At least one field besides version is required');

export const documentCommandSchema = z.object({ version: z.number().int().min(1) }).strict();
export const rejectDocumentSchema = z.object({ version: z.number().int().min(1), reason: z.string().trim().min(1).max(500) }).strict();
export const cancelDocumentSchema = z.object({ version: z.number().int().min(1), reason: z.string().trim().min(1).max(500) }).strict();
export const inventoryReadQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20),
  warehouseId: id.optional(), productId: id.optional(), categoryId: id.optional(), locationId: id.optional(), lotId: id.optional(), serialId: id.optional(),
  movementType: z.enum(['OPENING', 'STOCK_IN', 'STOCK_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN_IN', 'RETURN_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL']).optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(),
  lowStock: z.enum(['true', 'false']).optional(), status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'from must be before or equal to to', path: ['to'] });

