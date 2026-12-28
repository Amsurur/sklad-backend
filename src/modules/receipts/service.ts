import type { Receipt } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { sumMoney, toNumber, totalOf, unitCost } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { addStock, findProducts, getWarehouseId } from '../../lib/stock.js';
import { toDateOnly } from '../../lib/time.js';
import { batchInclude, toBatch } from '../batches/service.js';
import type { receiptDetailsSchema, receiptInput, receiptSchema } from './schema.js';

function toReceipt(
  receipt: Receipt & { _count: { batches: number } },
): z.input<typeof receiptSchema> {
  return {
    id: receipt.id,
    number: receipt.number,
    date: toDateOnly(receipt.date),
    itemsCount: receipt._count.batches,
    purchaseTotal: toNumber(receipt.purchaseTotal),
    expenseTotal: toNumber(receipt.expenseTotal),
    total: toNumber(receipt.purchaseTotal.plus(receipt.expenseTotal)),
  };
}

/** Приход: по одной партии на товар, у каждой своя реальная цена */
export async function insertReceipt(
  tx: Tx,
  input: z.output<typeof receiptInput>,
  at = new Date(),
): Promise<string> {
  await findProducts(
    tx,
    input.items.map((i) => i.productId),
  );
  const warehouseId = await getWarehouseId(tx);
  const purchaseTotal = totalOf(
    input.items.map((i) => ({ quantity: i.quantity, price: i.purchasePrice })),
  );
  const expenseTotal = sumMoney(input.expenses.map((e) => e.amount));
  const number = await nextNumber(tx, 'receipt');
  const date = new Date(input.date);

  const receipt = await tx.receipt.create({
    data: {
      number,
      date,
      purchaseTotal,
      expenseTotal,
      createdAt: at,
      expenses: { create: input.expenses },
    },
  });
  for (const [index, { productId, quantity, purchasePrice }] of input.items.entries()) {
    const batch = await tx.batch.create({
      data: {
        number: `${number}-${index + 1}`,
        receiptId: receipt.id,
        productId,
        date,
        quantity,
        purchasePrice,
        unitCost: unitCost(purchasePrice, purchaseTotal, expenseTotal),
      },
    });
    await addStock(tx, warehouseId, [{ batchId: batch.id, quantity }]);
    await tx.stockMovement.create({
      data: {
        type: 'RECEIPT',
        productId,
        batchId: batch.id,
        toLocationId: warehouseId,
        quantity,
        refId: receipt.id,
        createdAt: at,
      },
    });
  }
  return receipt.id;
}

export async function createReceipt(input: z.output<typeof receiptInput>) {
  return getReceipt(await prisma.$transaction((tx) => insertReceipt(tx, input)));
}

export async function listReceipts(query: PageQuery) {
  const rows = await prisma.receipt.findMany({
    include: { _count: { select: { batches: true } } },
    ...pageArgs(query),
  });
  return toPage(rows.map(toReceipt), query.limit);
}

export async function getReceipt(id: string): Promise<z.input<typeof receiptDetailsSchema>> {
  const receipt = await prisma.receipt.findUnique({
    where: { id },
    include: {
      _count: { select: { batches: true } },
      batches: { include: batchInclude },
      expenses: true,
    },
  });
  if (!receipt) throw AppError.notFound();
  // «П-0001-10» должна идти после «П-0001-2»
  const byNumber = new Intl.Collator('ru', { numeric: true });
  return {
    ...toReceipt(receipt),
    batches: receipt.batches.map(toBatch).sort((a, b) => byNumber.compare(a.number, b.number)),
    expenses: receipt.expenses.map((e) => ({ name: e.name, amount: toNumber(e.amount) })),
  };
}
