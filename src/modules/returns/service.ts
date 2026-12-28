import type { Prisma, ReturnStatus } from '@prisma/client';
import type { z } from 'zod';
import { keepAlive } from '../../lib/alive.js';
import { AppError } from '../../lib/errors.js';
import { toNumber } from '../../lib/money.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { addStock } from '../../lib/stock.js';
import { shopOf, type Cashier } from '../pos/service.js';
import { requireShop } from '../shops/service.js';
import type { returnInput, returnSchema } from './schema.js';

const ref = { select: { id: true, name: true } } as const;
const include = {
  cashier: ref,
  saleItem: { include: { product: ref, sale: { select: { shop: ref } } } },
} satisfies Prisma.ReturnRequestInclude;

function toReturn(
  row: Prisma.ReturnRequestGetPayload<{ include: typeof include }>,
): z.input<typeof returnSchema> {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    product: row.saleItem.product,
    quantity: row.quantity,
    reason: row.reason,
    sum: toNumber(row.saleItem.price.times(row.quantity)),
    status: row.status,
    cashier: row.cashier,
    shop: row.saleItem.sale.shop,
  };
}

const getReturn = async (id: string) =>
  toReturn(await prisma.returnRequest.findUniqueOrThrow({ where: { id }, include }));

export async function listReturns(
  query: PageQuery & { status?: ReturnStatus | undefined },
  cashierId?: string,
) {
  const rows = await prisma.returnRequest.findMany({
    where: { status: query.status, cashierId },
    include,
    ...pageArgs(query),
  });
  return toPage(rows.map(toReturn), query.limit);
}

export async function createReturn(cashier: Cashier, input: z.output<typeof returnInput>) {
  const shopId = shopOf(cashier);
  const id = await prisma.$transaction(async (tx) => {
    // Блокировка позиции: два запроса сразу не вернут больше, чем продано
    await tx.$queryRaw`SELECT 1 FROM "SaleItem" WHERE "id" = ${input.saleItemId}::uuid FOR UPDATE`;
    const item = await tx.saleItem.findFirst({
      where: { id: input.saleItemId, sale: { shopId } },
      include: { returns: { where: { status: { not: 'REJECTED' } } } },
    });
    if (!item) throw AppError.notFound('Продажа не найдена');
    const alive = await keepAlive(tx, 'Product', [item.productId]);
    if (alive.size === 0) throw AppError.notFound('Товар удалён');
    await requireShop(tx, shopId);

    const left = item.returns.reduce((sum, r) => sum - r.quantity, item.quantity);
    if (input.quantity > left) {
      throw AppError.validation([{ path: 'quantity', message: `Можно вернуть не больше ${left}` }]);
    }
    const created = await tx.returnRequest.create({ data: { ...input, cashierId: cashier.id } });
    return created.id;
  });
  return getReturn(id);
}

/** Решение принимается один раз: из PENDING в другой статус */
export async function decideReturn(id: string, status: 'APPROVED' | 'REJECTED') {
  const at = new Date();
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.returnRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status, decidedAt: at },
    });
    const request = await tx.returnRequest.findUnique({
      where: { id },
      include: { saleItem: { include: { sale: true } } },
    });
    if (!request) throw AppError.notFound();
    if (count === 0) throw AppError.invalidStatus();
    if (status === 'REJECTED') return;

    const { saleItem } = request;
    await tx.$queryRaw`SELECT 1 FROM "SaleItem" WHERE "id" = ${saleItem.id}::uuid FOR UPDATE`;
    const batches = await tx.saleItemBatch.findMany({
      where: { saleItemId: saleItem.id },
      orderBy: [{ batch: { date: 'asc' } }, { batchId: 'asc' }],
    });
    // Товар возвращается в те же партии, из которых был продан
    let left = request.quantity;
    for (const { batchId, quantity, returnedQuantity } of batches) {
      const part = Math.min(left, quantity - returnedQuantity);
      if (part === 0) continue;
      left -= part;
      await tx.saleItemBatch.update({
        where: { saleItemId_batchId: { saleItemId: saleItem.id, batchId } },
        data: { returnedQuantity: { increment: part } },
      });
      await addStock(tx, saleItem.sale.shopId, [{ batchId, quantity: part }]);
      await tx.stockMovement.create({
        data: {
          type: 'RETURN',
          productId: saleItem.productId,
          batchId,
          toLocationId: saleItem.sale.shopId,
          quantity: part,
          refId: id,
          createdAt: at,
        },
      });
    }
    if (left > 0) throw new Error(`return ${id} exceeds the sold quantity`);
  });
  return getReturn(id);
}
