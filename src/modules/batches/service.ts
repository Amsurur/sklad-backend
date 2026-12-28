import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { toNumber } from '../../lib/money.js';
import { toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { toDateOnly } from '../../lib/time.js';
import type { batchSchema } from '../products/schema.js';

export const batchInclude = {
  product: { select: { id: true, name: true } },
  stock: { where: { location: { type: 'WAREHOUSE' } }, select: { quantity: true } },
} satisfies Prisma.BatchInclude;

type BatchRow = Prisma.BatchGetPayload<{ include: typeof batchInclude }>;

export function toBatch(batch: BatchRow): z.input<typeof batchSchema> {
  return {
    id: batch.id,
    number: batch.number,
    date: toDateOnly(batch.date),
    product: batch.product,
    quantity: batch.quantity,
    warehouseQty: batch.stock[0]?.quantity ?? 0,
    purchasePrice: toNumber(batch.purchasePrice),
    unitCost: toNumber(batch.unitCost),
  };
}

export async function listBatches(
  query: PageQuery & {
    productId?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  },
) {
  const rows = await prisma.batch.findMany({
    where: {
      productId: query.productId,
      date: {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      },
    },
    include: batchInclude,
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  return toPage(rows.map(toBatch), query.limit);
}
