// Кассир не должен видеть закупочную, реальную и оптовую цену и остаток склада.
// Не добавляйте их в эти схемы.

import { z } from 'zod';
import {
  dateSchema,
  lineSchema,
  qtyItemSchema,
  searchSchema,
  uniqueItems,
} from '../../lib/schemas.js';

export const posSearchQuery = z.object({ search: searchSchema.optional() });
export const saleInput = z.object({ items: uniqueItems(qtyItemSchema) });
export const salesQuery = z.object({
  date: dateSchema.optional().describe('YYYY-MM-DD, по умолчанию сегодня'),
});

export const posProductSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  quantity: z.number().int().describe('Остаток в магазине кассира'),
  price: z.number(),
});

export const saleSchema = z.object({
  id: z.string(),
  createdAt: z.iso.datetime(),
  total: z.number(),
  items: z.array(
    lineSchema.extend({
      id: z.string().describe('saleItemId, нужен для возврата'),
      returnableQty: z.number().int(),
    }),
  ),
});
