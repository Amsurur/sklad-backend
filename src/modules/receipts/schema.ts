import { z } from 'zod';
import {
  dateSchema,
  idSchema,
  moneySchema,
  nameSchema,
  quantitySchema,
  uniqueItems,
} from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { batchSchema } from '../products/schema.js';

export const receiptInput = z.object({
  date: dateSchema.refine((date) => date <= today(), 'Дата не может быть в будущем'),
  items: uniqueItems(
    z.object({ productId: idSchema, quantity: quantitySchema, purchasePrice: moneySchema }),
  ),
  expenses: z.array(z.object({ name: nameSchema, amount: moneySchema })).max(20),
});

export const receiptSchema = z.object({
  id: z.string(),
  number: z.string().describe('П-0001'),
  date: z.string().describe('YYYY-MM-DD'),
  itemsCount: z.number().int(),
  purchaseTotal: z.number(),
  expenseTotal: z.number(),
  total: z.number(),
});
export const receiptDetailsSchema = receiptSchema.extend({
  batches: z.array(batchSchema),
  expenses: z.array(z.object({ name: z.string(), amount: z.number() })),
});
