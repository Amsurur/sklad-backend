import { z } from 'zod';
import {
  idSchema,
  lineSchema,
  pageQuery,
  qtyItemSchema,
  refSchema,
  uniqueItems,
} from '../../lib/schemas.js';

export const transferInput = z.object({ shopId: idSchema, items: uniqueItems(qtyItemSchema) });

const shipmentTypeSchema = z.enum(['TRANSFER', 'ORDER']);
export const shipmentsQuery = pageQuery.extend({ type: shipmentTypeSchema.optional() });

export const shipmentSchema = z.object({
  id: z.string(),
  number: z.string().describe('Н-0001'),
  type: shipmentTypeSchema,
  createdAt: z.iso.datetime(),
  recipient: refSchema.describe('Магазин или оптовик'),
  itemsCount: z.number().int(),
  total: z.number(),
});
export const shipmentDetailsSchema = shipmentSchema.extend({
  items: z.array(lineSchema),
  orderId: z.string().nullable(),
});
