import { z } from 'zod';
import { idSchema, pageQuery, quantitySchema, refSchema, textSchema } from '../../lib/schemas.js';

export const returnStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export const returnsQuery = pageQuery.extend({ status: returnStatusSchema.optional() });
export const returnInput = z.object({
  saleItemId: idSchema,
  quantity: quantitySchema,
  reason: textSchema.min(1),
});

export const returnSchema = z.object({
  id: z.string(),
  createdAt: z.iso.datetime(),
  product: refSchema,
  quantity: z.number().int(),
  reason: z.string(),
  sum: z.number(),
  status: returnStatusSchema,
  cashier: refSchema,
  shop: refSchema,
});
