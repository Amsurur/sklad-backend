import { z } from 'zod';
import { idSchema, moneySchema, refSchema, uniqueItems } from '../../lib/schemas.js';

export const orderLinkInput = z.object({
  wholesalerId: idSchema.optional().describe('Нет: ссылка для нового оптовика'),
  expiresAt: z.iso
    .datetime({ offset: true })
    .refine((value) => new Date(value) > new Date(), 'Срок должен быть в будущем')
    .optional()
    .describe('Нет: ссылка без срока'),
  items: uniqueItems(z.object({ productId: idSchema, price: moneySchema })),
});
export const orderLinkPatch = z.object({ isActive: z.boolean() });

export const orderLinkSchema = z.object({
  id: z.string(),
  token: z.string(),
  wholesaler: refSchema.nullable(),
  itemsCount: z.number().int(),
  expiresAt: z.iso.datetime().nullable(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'DISABLED']),
  createdAt: z.iso.datetime(),
});
