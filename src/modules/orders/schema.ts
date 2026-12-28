import { z } from 'zod';
import { lineSchema, pageQuery, refSchema } from '../../lib/schemas.js';

export const orderStatusSchema = z.enum(['NEW', 'SHIPPED', 'COMPLETED', 'CANCELLED']);
export const ordersQuery = pageQuery.extend({ status: orderStatusSchema.optional() });

export const orderSchema = z.object({
  id: z.string(),
  number: z.string().describe('З-0001'),
  status: orderStatusSchema,
  createdAt: z.iso.datetime(),
  wholesaler: refSchema,
  contactName: z.string(),
  contactPhone: z.string(),
  itemsCount: z.number().int(),
  total: z.number(),
});
export const orderDetailsSchema = orderSchema.extend({
  items: z.array(
    lineSchema.extend({ warehouseQty: z.number().int().describe('Остаток на складе сейчас') }),
  ),
  shipment: z.object({ id: z.string(), number: z.string() }).nullable(),
});
