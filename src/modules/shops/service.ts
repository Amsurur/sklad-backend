import type { Location } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { toNumber } from '../../lib/money.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { monthRange, today } from '../../lib/time.js';
import { shopIncome } from '../reports/service.js';
import type { shopInput, shopPatch, shopSchema } from './schema.js';

/** 404, если магазина нет или это склад */
export async function requireShop(tx: Tx, id: string): Promise<void> {
  const shop = await tx.location.findFirst({ where: { id, type: 'SHOP' }, select: { id: true } });
  if (!shop) throw AppError.notFound('Магазин не найден');
}

async function toShops(shops: Location[]): Promise<z.input<typeof shopSchema>[]> {
  const [stock, income] = await Promise.all([
    prisma.stock.groupBy({
      by: ['locationId'],
      where: { locationId: { in: shops.map((s) => s.id) } },
      _sum: { quantity: true },
    }),
    shopIncome(monthRange(today().slice(0, 7))),
  ]);
  const quantity = new Map(stock.map((s) => [s.locationId, s._sum.quantity]));
  return shops.map((s) => ({
    id: s.id,
    name: s.name,
    address: s.address,
    stockQty: quantity.get(s.id) ?? 0,
    monthIncome: toNumber(income.get(s.id)),
  }));
}

export async function listShops() {
  const shops = await prisma.location.findMany({
    where: { type: 'SHOP' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return { items: await toShops(shops), nextCursor: null };
}

export async function createShop({ name, address }: z.output<typeof shopInput>) {
  const shop = await prisma.location.create({
    data: { type: 'SHOP', name, address: address || null },
  });
  const [dto] = await toShops([shop]);
  return dto!;
}

export async function updateShop(id: string, { name, address }: z.output<typeof shopPatch>) {
  await requireShop(prisma, id);
  const shop = await prisma.location.update({
    where: { id },
    data: { name, ...(address === undefined ? {} : { address: address || null }) },
  });
  const [dto] = await toShops([shop]);
  return dto!;
}
