// Эти ответы видит любой, у кого есть ссылка. Остатки, реальные цены и данные
// оптовика сюда не добавлять.

import { z } from 'zod';
import {
  lineSchema,
  nameSchema,
  phoneSchema,
  qtyItemSchema,
  uniqueItems,
} from '../../lib/schemas.js';

export const tokenParams = z.object({ token: z.string().min(1).max(64) });

export const publicOrderInput = z.object({
  name: nameSchema,
  phone: phoneSchema,
  items: uniqueItems(qtyItemSchema),
});

export const publicLinkSchema = z.object({
  expiresAt: z.iso.datetime().nullable(),
  items: z.array(
    z.object({
      productId: z.string(),
      name: z.string(),
      color: z.string().nullable(),
      price: z.number(),
    }),
  ),
});
export const publicOrderSchema = z.object({
  number: z.string(),
  total: z.number(),
  items: z.array(lineSchema),
});
