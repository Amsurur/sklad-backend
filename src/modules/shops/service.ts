import type { Location } from '@prisma/client';
import type { z } from 'zod';
import { keepAlive, lockForDelete, refuseIfUsed } from '../../lib/alive.js';
import { AppError } from '../../lib/errors.js';
import { toNumber } from '../../lib/money.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { monthRange, today } from '../../lib/time.js';
import { shopIncome } from '../reports/service.js';
import type { shopInput, shopPatch, shopSchema } from './schema.js';

/** 404, если магазина нет, он удалён или это склад */
export async function requireShop(tx: Tx, id: string): Promise<void> {
  const shop = await tx.location.findFirst({ where: { id, type: 'SHOP' }, select: { id: true } });
  if (!shop || !(await keepAlive(tx, 'Location', [id])).has(id)) {
    throw AppError.notFound('Магазин не найден');
  }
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
    where: { type: 'SHOP', deletedAt: null },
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

export async function deleteShop(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Склад удалить нельзя: для этого endpoint его не существует
    const shop = await tx.location.findFirst({ where: { id, type: 'SHOP' }, select: { id: true } });
    if (!shop) throw AppError.notFound('Магазин не найден');
    await lockForDelete(tx, 'Location', id, 'Магазин не найден');
    const cashiers = await tx.user.count({ where: { shopId: id, isActive: true } });
    const pendingReturns = await tx.returnRequest.count({
      where: { saleItem: { sale: { shopId: id } }, status: 'PENDING' },
    });
    // Остаток читаем последним: возврат могли разрешить только что
    const inStock = await tx.stock.count({ where: { locationId: id, quantity: { gt: 0 } } });
    refuseIfUsed([
      [inStock > 0, 'в магазине есть товар'],
      [cashiers > 0, 'сначала отключите кассиров или переведите их в другой магазин'],
      [pendingReturns > 0, 'есть запрос на возврат без решения'],
    ]);

    // Товар попадает в магазин только по накладной, без неё не бывает и продаж
    const { _count: used } = await tx.location.findUniqueOrThrow({
      where: { id },
      select: { _count: { select: { users: true, shipments: true } } },
    });
    if (used.users + used.shipments === 0) {
      await tx.location.delete({ where: { id } });
    } else {
      await tx.location.update({ where: { id }, data: { deletedAt: new Date() } });
    }
  });
}
