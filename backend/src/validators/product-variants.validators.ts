import { z } from 'zod';

const decimal = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,4})?$/).nullable().optional();
const option = z.string().trim().min(1).max(80).nullable().optional();

export const productVariantSchema = z.object({
  sku: z.string().trim().min(1).max(64),
  color: option,
  size: option,
  costPrice: decimal,
  sellingPrice: decimal,
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
}).strict();

export const productVariantPatchSchema = productVariantSchema.partial().refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const productVariantBulkSchema = z.object({
  variants: z.array(productVariantSchema).min(1).max(900),
}).superRefine((value, context) => {
  const seen = new Set<string>();
  for (const [index, variant] of value.variants.entries()) {
    const key = `${variant.color ?? ''}\u0000${variant.size ?? ''}`;
    if (seen.has(key)) context.addIssue({ code: 'custom', path: ['variants', index], message: 'Duplicate color and size combination' });
    seen.add(key);
  }
});
