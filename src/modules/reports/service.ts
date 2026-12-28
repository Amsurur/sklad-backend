import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { sumMoney, toNumber } from '../../lib/money.js';
import { prisma } from '../../lib/prisma.js';
import { inRange, monthRange, today, type Range } from '../../lib/time.js';
import type { dashboardSchema } from './schema.js';

type Decimal = Prisma.Decimal;

const at = (alias: string) => Prisma.raw(`${alias}."createdAt"`);

/**
 * Проданные позиции магазинов за период: продажи с плюсом, разрешённые возвраты
 * с минусом. Возврат относится к дню, когда его разрешили.
 */
const shopLines = (range: Range) => Prisma.sql`
  SELECT s."shopId", i."productId", i."quantity", i."price", s."createdAt" AS at
  FROM "SaleItem" i JOIN "Sale" s ON s."id" = i."saleId"
  WHERE ${inRange(at('s'), range)}
  UNION ALL
  SELECT s."shopId", i."productId", -r."quantity", i."price", r."decidedAt"
  FROM "ReturnRequest" r
  JOIN "SaleItem" i ON i."id" = r."saleItemId"
  JOIN "Sale" s ON s."id" = i."saleId"
  WHERE r."status" = 'APPROVED' AND ${inRange(Prisma.raw('r."decidedAt"'), range)}`;

const wholesaleLines = (range: Range) => Prisma.sql`
  SELECT i."productId", i."quantity", i."price", s."createdAt" AS at
  FROM "ShipmentItem" i JOIN "Shipment" s ON s."id" = i."shipmentId"
  WHERE s."type" = 'ORDER' AND ${inRange(at('s'), range)}`;

const DAY = Prisma.sql`to_char(at + interval '5 hours', 'YYYY-MM-DD')`;

/** Выручка по магазинам за период: shopId → сумма */
export async function shopIncome(range: Range): Promise<Map<string, Decimal>> {
  const rows = await prisma.$queryRaw<{ shopId: string; sum: Decimal }[]>`
    SELECT "shopId", SUM("quantity" * "price") AS sum
    FROM (${shopLines(range)}) l GROUP BY "shopId"`;
  return new Map(rows.map((r) => [r.shopId, r.sum]));
}

/** Все дни месяца, а для текущего только до сегодняшнего */
function daysOf(month: string): string[] {
  const last = today();
  const days: string[] = [];
  const day = new Date(`${month}-01T00:00:00Z`);
  while (day.toISOString().startsWith(month) && day.toISOString().slice(0, 10) <= last) {
    days.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return days;
}

export async function getDashboard(
  month = today().slice(0, 7),
): Promise<z.input<typeof dashboardSchema>> {
  const range = monthRange(month);
  const days = daysOf(month);
  const nextMonth = new Date(`${month}-01T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);

  // Одна transaction с одним снимком базы, чтобы цифры сходились между собой
  return prisma.$transaction(
    async (tx) => {
      const byDay = await tx.$queryRaw<{ date: string; shops: Decimal; wholesale: Decimal }[]>`
        SELECT date, SUM(shops) AS shops, SUM(wholesale) AS wholesale FROM (
          SELECT ${DAY} AS date, "quantity" * "price" AS shops, 0 AS wholesale
          FROM (${shopLines(range)}) a
          UNION ALL
          SELECT ${DAY}, 0, "quantity" * "price" FROM (${wholesaleLines(range)}) b
        ) d GROUP BY date`;

      const topProducts = await tx.$queryRaw<
        { id: string; name: string; quantity: number; sum: Decimal }[]
      >`
        SELECT p."id", p."name", SUM(l."quantity")::int AS quantity,
          SUM(l."quantity" * l."price") AS sum
        FROM (
          SELECT "productId", "quantity", "price" FROM (${shopLines(range)}) a
          UNION ALL
          SELECT "productId", "quantity", "price" FROM (${wholesaleLines(range)}) b
        ) l JOIN "Product" p ON p."id" = l."productId"
        GROUP BY p."id" HAVING SUM(l."quantity") > 0
        ORDER BY sum DESC, p."name" LIMIT 5`;

      // Себестоимость проданного: по партиям, из которых товар списан
      const [cost] = await tx.$queryRaw<{ sum: Decimal | null }[]>`
        SELECT SUM(CASE WHEN m."type" = 'RETURN' THEN -m."quantity" ELSE m."quantity" END
          * b."unitCost") AS sum
        FROM "StockMovement" m JOIN "Batch" b ON b."id" = m."batchId"
        WHERE m."type" IN ('SALE', 'ORDER', 'RETURN') AND ${inRange(at('m'), range)}`;

      const [debt] = await tx.$queryRaw<{ total: Decimal | null; count: number }[]>`
        SELECT SUM(debt) AS total, COUNT(*)::int AS count FROM (
          SELECT "wholesalerId", SUM(amount) AS debt FROM (
            SELECT "wholesalerId", "total" AS amount FROM "Shipment" WHERE "type" = 'ORDER'
            UNION ALL
            SELECT "wholesalerId", -"amount" FROM "Payment"
          ) a GROUP BY "wholesalerId" HAVING SUM(amount) > 0
        ) d`;

      const receipts = await tx.receipt.aggregate({
        where: { date: { gte: new Date(`${month}-01`), lt: nextMonth } },
        _sum: { purchaseTotal: true, expenseTotal: true },
      });
      const newOrdersCount = await tx.order.count({ where: { status: 'NEW' } });
      const pendingReturnsCount = await tx.returnRequest.count({ where: { status: 'PENDING' } });

      const shops = sumMoney(byDay.map((d) => d.shops));
      const wholesale = sumMoney(byDay.map((d) => d.wholesale));
      const income = shops.plus(wholesale);
      const purchases = new Prisma.Decimal(receipts._sum.purchaseTotal ?? 0);
      const receiptExpenses = new Prisma.Decimal(receipts._sum.expenseTotal ?? 0);
      const expenses = purchases.plus(receiptExpenses);

      return {
        month,
        income: {
          total: toNumber(income),
          shops: toNumber(shops),
          wholesale: toNumber(wholesale),
        },
        expenses: {
          total: toNumber(expenses),
          purchases: toNumber(purchases),
          receiptExpenses: toNumber(receiptExpenses),
        },
        balance: toNumber(income.minus(expenses)),
        profit: toNumber(income.minus(cost?.sum ?? 0)),
        debt: { total: toNumber(debt?.total), debtorsCount: debt?.count ?? 0 },
        incomeByDay: days.map((date) => {
          const day = byDay.find((d) => d.date === date);
          return { date, shops: toNumber(day?.shops), wholesale: toNumber(day?.wholesale) };
        }),
        topProducts: topProducts.map(({ id, name, quantity, sum }) => ({
          product: { id, name },
          quantity,
          sum: toNumber(sum),
        })),
        newOrdersCount,
        pendingReturnsCount,
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
