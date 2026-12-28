import { z } from 'zod';
import { moneySchema, nameSchema, patchOf, refSchema, textSchema } from '../../lib/schemas.js';

export const productInput = z.object({
  name: nameSchema,
  color: textSchema.optional(),
  wholesalePrice: moneySchema,
  retailPrice: moneySchema,
});
export const productPatch = patchOf(productInput);

export const productSchema = z.object({
  id: z.string(),
  code: z.string().describe('SK-0001'),
  name: z.string(),
  color: z.string().nullable(),
  wholesalePrice: z.number(),
  retailPrice: z.number(),
  warehouseQty: z.number().int(),
  shopsQty: z.number().int(),
  lastUnitCost: z
    .number()
    .nullable()
    .describe('Реальная цена последней партии. null, если прихода ещё не было'),
});

export const batchSchema = z.object({
  id: z.string(),
  number: z.string().describe('П-0001-1'),
  date: z.string().describe('YYYY-MM-DD'),
  product: refSchema,
  quantity: z.number().int().describe('Сколько пришло'),
  warehouseQty: z.number().int().describe('Сколько осталось на складе'),
  purchasePrice: z.number(),
  unitCost: z.number().describe('Реальная цена'),
});

export const productDetailsSchema = productSchema.extend({
  batches: z.array(batchSchema),
  shops: z.array(z.object({ shop: refSchema, quantity: z.number().int() })),
});

export const movementSchema = z.object({
  id: z.string(),
  createdAt: z.iso.datetime(),
  type: z.enum(['RECEIPT', 'TRANSFER', 'ORDER', 'SALE', 'RETURN']),
  batchNumber: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  quantity: z.number().int(),
});
