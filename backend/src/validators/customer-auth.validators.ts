import { z } from 'zod';

const phone = z.string().trim().min(9).max(20).regex(/^[+\d\s().-]+$/, 'Phone number is invalid');
const pin = z.string().regex(/^\d{6}$/, 'PIN must contain exactly 6 digits');

export const customerRegisterSchema = z.object({
  phone,
  pin,
  confirmPin: pin,
  privacyConsent: z.literal(true),
  displayName: z.string().trim().min(1).max(160).optional(),
}).refine((value) => value.pin === value.confirmPin, { path: ['confirmPin'], message: 'PIN confirmation does not match' });

export const customerLoginSchema = z.object({ phone, pin });

export type CustomerRegisterInput = z.infer<typeof customerRegisterSchema>;
export type CustomerLoginInput = z.infer<typeof customerLoginSchema>;
