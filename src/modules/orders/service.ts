import type { OrderStatus, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { toLine, toNumber } from '../../lib/money.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { getWarehouseId, stockByProduct } from '../../lib/stock.js';
import { insertShipment } from '../shipments/service.js';
import type { orderDetailsSchema, orderSchema } from './schema.js';

const include = {
  wholesaler: { select: { id: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.OrderInclude;

function toOrder(
  order: Prisma.OrderGetPayload<{ include: typeof include }>,
): z.input<typeof orderSchema> {
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    createdAt: order.createdAt.toISOString(),
    wholesaler: order.wholesaler,
    contactName: order.contactName,
    contactPhone: order.contactPhone,
    itemsCount: order._count.items,
    total: toNumber(order.total),
  };
}

export async function listOrders(query: PageQuery & { status?: OrderStatus | undefined }) {
  const rows = await prisma.order.findMany({
    where: { status: query.status },
    include,
    ...pageArgs(query),
  });
  return toPage(rows.map(toOrder), query.limit);
}

export async function getOrder(id: string): Promise<z.input<typeof orderDetailsSchema>> {
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      ...include,
      items: { include: { product: true } },
      shipment: { select: { id: true, number: true } },
    },
  });
  if (!order) throw AppError.notFound();
  const stock = await stockByProduct(
    prisma,
    await getWarehouseId(prisma),
    order.items.map((i) => i.productId),
  );
  return {
    ...toOrder(order),
    items: order.items.map((item) => ({
      ...toLine(item),
      warehouseQty: stock.get(item.productId) ?? 0,
    })),
    shipment: order.shipment,
  };
}

/**
 * Меняет статус, только если он сейчас равен `from`. Строка заказа блокируется,
 * поэтому второй такой же запрос получит INVALID_STATUS.
 */
async function changeStatus(tx: Tx, id: string, from: OrderStatus, to: OrderStatus) {
  const { count } = await tx.order.updateMany({
    where: { id, status: from },
    data: { status: to },
  });
  if (count === 1) return;
  const exists = await tx.order.findUnique({ where: { id }, select: { id: true } });
  throw exists ? AppError.invalidStatus() : AppError.notFound();
}

export async function shipOrderTx(tx: Tx, id: string, at?: Date): Promise<void> {
  await changeStatus(tx, id, 'NEW', 'SHIPPED');
  const order = await tx.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
  await insertShipment(
    tx,
    { type: 'ORDER', wholesalerId: order.wholesalerId, orderId: id },
    order.items.map(({ productId, quantity, price }) => ({ productId, quantity, price })),
    at,
  );
}

export async function shipOrder(id: string) {
  await prisma.$transaction((tx) => shipOrderTx(tx, id));
  return getOrder(id);
}

export async function completeOrder(id: string) {
  await changeStatus(prisma, id, 'SHIPPED', 'COMPLETED');
  return getOrder(id);
}

export async function cancelOrder(id: string) {
  await changeStatus(prisma, id, 'NEW', 'CANCELLED');
  return getOrder(id);
}
