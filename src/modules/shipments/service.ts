import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { toLine, toNumber, totalOf } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { findProducts, getWarehouseId, moveStock, type QtyItem } from '../../lib/stock.js';
import { requireShop } from '../shops/service.js';
import type { shipmentDetailsSchema, shipmentSchema, transferInput } from './schema.js';

const include = {
  shop: { select: { id: true, name: true } },
  wholesaler: { select: { id: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.ShipmentInclude;

function toShipment(
  row: Prisma.ShipmentGetPayload<{ include: typeof include }>,
): z.input<typeof shipmentSchema> {
  return {
    id: row.id,
    number: row.number,
    type: row.type,
    createdAt: row.createdAt.toISOString(),
    // В базе есть CHECK: заполнено ровно одно из двух
    recipient: (row.shop ?? row.wholesaler)!,
    itemsCount: row._count.items,
    total: toNumber(row.total),
  };
}

type Recipient =
  { type: 'TRANSFER'; shopId: string } | { type: 'ORDER'; wholesalerId: string; orderId: string };

/** Любой выход со склада: накладная, списание по FIFO и движения */
export async function insertShipment(
  tx: Tx,
  recipient: Recipient,
  items: (QtyItem & { price: Prisma.Decimal })[],
  at = new Date(),
): Promise<string> {
  const from = await getWarehouseId(tx);
  const shipment = await tx.shipment.create({
    data: {
      ...recipient,
      number: await nextNumber(tx, 'shipment'),
      total: totalOf(items),
      createdAt: at,
    },
  });
  const taken = await moveStock(tx, {
    type: recipient.type,
    items,
    from,
    ...(recipient.type === 'TRANSFER' ? { to: recipient.shopId } : {}),
    refId: shipment.id,
    at,
  });
  for (const { productId, quantity, price } of items) {
    await tx.shipmentItem.create({
      data: {
        shipmentId: shipment.id,
        productId,
        quantity,
        price,
        batches: { create: taken.get(productId) },
      },
    });
  }
  return shipment.id;
}

export async function insertTransfer(
  tx: Tx,
  { shopId, items }: z.output<typeof transferInput>,
  at?: Date,
): Promise<string> {
  await requireShop(tx, shopId);
  const products = await findProducts(
    tx,
    items.map((i) => i.productId),
  );
  return insertShipment(
    tx,
    { type: 'TRANSFER', shopId },
    items.map((i) => ({ ...i, price: products.get(i.productId)!.retailPrice })),
    at,
  );
}

export async function createTransfer(input: z.output<typeof transferInput>) {
  return getShipment(await prisma.$transaction((tx) => insertTransfer(tx, input)));
}

export async function listShipments(
  query: PageQuery & { type?: 'TRANSFER' | 'ORDER' | undefined },
  wholesalerId?: string,
) {
  const rows = await prisma.shipment.findMany({
    where: { type: query.type, wholesalerId },
    include,
    ...pageArgs(query),
  });
  return toPage(rows.map(toShipment), query.limit);
}

export async function getShipment(id: string): Promise<z.input<typeof shipmentDetailsSchema>> {
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    include: { ...include, items: { include: { product: true } } },
  });
  if (!shipment) throw AppError.notFound();
  return {
    ...toShipment(shipment),
    items: shipment.items.map(toLine),
    orderId: shipment.orderId,
  };
}
