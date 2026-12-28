import { z } from 'zod';
import { moneySchema, nameSchema, patchOf, phoneSchema, textSchema } from '../../lib/schemas.js';

export const wholesalerInput = z.object({
  name: nameSchema,
  phone: phoneSchema,
  shopName: textSchema.optional(),
  city: textSchema.optional(),
  address: textSchema.optional(),
});
export const wholesalerPatch = patchOf(wholesalerInput);
export const paymentInput = z.object({ amount: moneySchema });

export const wholesalerSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  shopName: z.string().nullable(),
  city: z.string().nullable(),
  address: z.string().nullable(),
  shippedTotal: z.number(),
  paidTotal: z.number(),
  debt: z.number().describe('shippedTotal − paidTotal'),
  ordersCount: z.number().int(),
});
export const paymentSchema = z.object({
  id: z.string(),
  amount: z.number(),
  createdAt: z.iso.datetime(),
});
