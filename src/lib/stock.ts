// Движение остатков. Все функции вызываются только внутри transaction.

import { Prisma } from '@prisma/client';
import { keepAlive } from './alive.js';
import { AppError, type StockShortage } from './errors.js';
import type { Tx } from './prisma.js';

export interface QtyItem {
  productId: string;
  quantity: number;
}

export interface BatchPart {
  batchId: string;
  quantity: number;
}

/**
 * Списывает товары из места хранения, начиная с самой старой партии (FIFO).
 * Возвращает, сколько взято из каждой партии, по каждому productId.
 *
 * Строки блокируются в одинаковом порядке, поэтому параллельные списания ждут
 * друг друга, а не попадают в deadlock. Если не хватает хотя бы одного товара,
 * ничего не списывается, а в ошибке перечислены все такие товары.
 */
export async function takeStock(
  tx: Tx,
  locationId: string,
  items: QtyItem[],
): Promise<Map<string, BatchPart[]>> {
  const productIds = items.map((item) => Prisma.sql`${item.productId}::uuid`);
  const rows = await tx.$queryRaw<{ productId: string; batchId: string; quantity: number }[]>`
    SELECT b."productId", s."batchId", s."quantity"
    FROM "Stock" s
    JOIN "Batch" b ON b."id" = s."batchId"
    WHERE s."locationId" = ${locationId}::uuid
      AND s."quantity" > 0
      AND b."productId" IN (${Prisma.join(productIds)})
    ORDER BY b."productId", b."date", b."id"
    FOR UPDATE OF s
  `;

  const taken = new Map<string, BatchPart[]>();
  const shortages: StockShortage[] = [];

  for (const { productId, quantity } of items) {
    let left = quantity;
    const parts: BatchPart[] = [];
    for (const row of rows) {
      if (row.productId !== productId || left === 0) continue;
      const part = Math.min(row.quantity, left);
      parts.push({ batchId: row.batchId, quantity: part });
      left -= part;
    }
    if (left > 0) shortages.push({ productId, requested: quantity, available: quantity - left });
    taken.set(productId, parts);
  }

  if (shortages.length > 0) throw AppError.insufficientStock(shortages);

  for (const { batchId, quantity } of [...taken.values()].flat()) {
    await tx.stock.update({
      where: { batchId_locationId: { batchId, locationId } },
      data: { quantity: { decrement: quantity } },
    });
  }
  return taken;
}

/** Кладёт партии в место хранения */
export async function addStock(tx: Tx, locationId: string, parts: BatchPart[]): Promise<void> {
  for (const { batchId, quantity } of parts) {
    await tx.stock.upsert({
      where: { batchId_locationId: { batchId, locationId } },
      create: { batchId, locationId, quantity },
      update: { quantity: { increment: quantity } },
    });
  }
}

/**
 * Списывает товары по FIFO, при передаче кладёт те же партии в новое место и
 * записывает движения. Возвращает партии по каждому productId.
 */
export async function moveStock(
  tx: Tx,
  move: {
    type: 'TRANSFER' | 'ORDER' | 'SALE';
    items: QtyItem[];
    from: string;
    to?: string;
    refId: string;
    at: Date;
  },
): Promise<Map<string, BatchPart[]>> {
  // Один порядок товаров для всех операций, чтобы не было deadlock
  const items = [...move.items].sort((a, b) => (a.productId < b.productId ? -1 : 1));
  const taken = await takeStock(tx, move.from, items);

  for (const [productId, parts] of taken) {
    if (move.to) await addStock(tx, move.to, parts);
    await tx.stockMovement.createMany({
      data: parts.map((part) => ({
        ...part,
        type: move.type,
        productId,
        fromLocationId: move.from,
        toLocationId: move.to ?? null,
        refId: move.refId,
        createdAt: move.at,
      })),
    });
  }
  return taken;
}

export async function getWarehouseId(tx: Tx): Promise<string> {
  const { id } = await tx.location.findFirstOrThrow({
    where: { type: 'WAREHOUSE' },
    select: { id: true },
  });
  return id;
}

/** Остаток товаров в одном месте: productId → количество */
export async function stockByProduct(
  tx: Tx,
  locationId: string,
  productIds: string[],
): Promise<Map<string, number>> {
  const rows = await tx.stock.findMany({
    where: { locationId, batch: { productId: { in: productIds } } },
    select: { quantity: true, batch: { select: { productId: true } } },
  });
  const result = new Map<string, number>();
  for (const { quantity, batch } of rows) {
    result.set(batch.productId, (result.get(batch.productId) ?? 0) + quantity);
  }
  return result;
}

/** 404, если хотя бы одного товара нет или он удалён */
export async function findProducts(tx: Tx, ids: string[]) {
  const alive = await keepAlive(tx, 'Product', ids);
  if (alive.size !== new Set(ids).size) throw AppError.notFound('Товар не найден');
  const products = await tx.product.findMany({ where: { id: { in: ids } } });
  return new Map(products.map((p) => [p.id, p]));
}
