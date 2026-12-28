// Кассир работает только со своим магазином. shopId берётся из базы по
// пользователю, а не из запроса.

import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { toLine, toNumber, totalOf } from '../../lib/money.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { findProducts, moveStock, stockByProduct } from '../../lib/stock.js';
import { dayRange, today } from '../../lib/time.js';
import type { AuthUser } from '../../plugins/auth.js';
import { productSearch } from '../products/service.js';
import type { posProductSchema, saleInput, saleSchema } from './schema.js';

export type Cashier = Pick<AuthUser, 'id' | 'shopId'>;

export function shopOf(cashier: Cashier): string {
  if (!cashier.shopId) throw AppError.forbidden();
  return cashier.shopId;
}

const include = {
  items: {
    include: {
      product: true,
      returns: { where: { status: { not: 'REJECTED' } }, select: { quantity: true } },
    },
  },
} satisfies Prisma.SaleInclude;

function toSale(
  sale: Prisma.SaleGetPayload<{ include: typeof include }>,
): z.input<typeof saleSchema> {
  return {
    id: sale.id,
    createdAt: sale.createdAt.toISOString(),
    total: toNumber(sale.total),
    items: sale.items.map((item) => ({
      ...toLine(item),
      id: item.id,
      // Удалённый товар вернуть нельзя: его остаток никто не увидит
      returnableQty: item.product.deletedAt
        ? 0
        : item.returns.reduce((left, r) => left - r.quantity, item.quantity),
    })),
  };
}

export async function listShopProducts(cashier: Cashier, search?: string) {
  const locationId = shopOf(cashier);
  const products = await prisma.product.findMany({
    // Всё, что когда-либо приходило в магазин: товар с нулём тоже виден
    where: {
      ...productSearch(search),
      deletedAt: null,
      batches: { some: { stock: { some: { locationId } } } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const stock = await stockByProduct(
    prisma,
    locationId,
    products.map((p) => p.id),
  );
  const items = products.map((p): z.input<typeof posProductSchema> => ({
    id: p.id,
    code: p.code,
    name: p.name,
    color: p.color,
    quantity: stock.get(p.id) ?? 0,
    price: toNumber(p.retailPrice),
  }));
  return { items, nextCursor: null };
}

export async function insertSale(
  tx: Tx,
  cashier: Cashier,
  { items }: z.output<typeof saleInput>,
  at = new Date(),
): Promise<string> {
  const shopId = shopOf(cashier);
  const products = await findProducts(
    tx,
    items.map((i) => i.productId),
  );
  // Цена всегда из базы
  const lines = items.map((i) => ({ ...i, price: products.get(i.productId)!.retailPrice }));
  const sale = await tx.sale.create({
    data: { shopId, cashierId: cashier.id, total: totalOf(lines), createdAt: at },
  });
  const taken = await moveStock(tx, { type: 'SALE', items, from: shopId, refId: sale.id, at });
  for (const { productId, quantity, price } of lines) {
    await tx.saleItem.create({
      data: {
        saleId: sale.id,
        productId,
        quantity,
        price,
        batches: { create: taken.get(productId) },
      },
    });
  }
  return sale.id;
}

export async function createSale(cashier: Cashier, input: z.output<typeof saleInput>) {
  const id = await prisma.$transaction((tx) => insertSale(tx, cashier, input));
  return toSale(await prisma.sale.findUniqueOrThrow({ where: { id }, include }));
}

export async function listSales(cashier: Cashier, date = today()) {
  const sales = await prisma.sale.findMany({
    where: { cashierId: cashier.id, createdAt: dayRange(date) },
    include,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return { items: sales.map(toSale), nextCursor: null };
}
