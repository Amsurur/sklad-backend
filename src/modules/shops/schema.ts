import { z } from 'zod';
import { nameSchema, patchOf, textSchema } from '../../lib/schemas.js';

export const shopInput = z.object({ name: nameSchema, address: textSchema.optional() });
export const shopPatch = patchOf(shopInput);

export const shopSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  stockQty: z.number().int(),
  monthIncome: z.number().describe('Выручка за текущий месяц'),
});
