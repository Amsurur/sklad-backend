import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { unitCost } from '../src/lib/money.js';
import { nextNumber } from '../src/lib/numbers.js';
import { prisma } from '../src/lib/prisma.js';
import { addStock, takeStock } from '../src/lib/stock.js';
import { today } from '../src/lib/time.js';
import { resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const warehouse = () => prisma.location.findFirstOrThrow({ where: { type: 'WAREHOUSE' } });
const productByCode = (code: string) => prisma.product.findUniqueOrThrow({ where: { code } });

it('unitCost matches the control example of the spec', () => {
  const costs = [6.4, 3.1, 9.8].map((price) => unitCost(price, 1976, 465).toFixed(2));
  expect(costs).toEqual(['7.91', '3.83', '12.11']);
});

it('today is the date in Dushanbe', () => {
  expect(today(new Date('2026-10-31T18:59:59Z'))).toBe('2026-10-31');
  expect(today(new Date('2026-10-31T19:00:00Z'))).toBe('2026-11-01');
});

describe('takeStock', () => {
  it('takes the oldest batch first, then the next one', async () => {
    const { id: locationId } = await warehouse();
    const { id: productId } = await productByCode('SK-0001');
    // Сковорода: старая партия 120 − 40 − 40 = 40, новая 60
    const taken = await prisma.$transaction((tx) =>
      takeStock(tx, locationId, [{ productId, quantity: 50 }]),
    );
    expect(taken.get(productId)?.map((p) => p.quantity)).toEqual([40, 10]);
  });

  it('lists every shortage and takes nothing', async () => {
    const { id: locationId } = await warehouse();
    const [pan, pot, thermos] = await Promise.all(
      ['SK-0001', 'SK-0003', 'SK-0002'].map(productByCode),
    );
    const before = await prisma.stock.findMany({ orderBy: [{ batchId: 'asc' }] });
    const attempt = prisma.$transaction((tx) =>
      takeStock(tx, locationId, [
        { productId: thermos!.id, quantity: 1 },
        { productId: pan!.id, quantity: 101 },
        { productId: pot!.id, quantity: 999 },
      ]),
    );
    await expect(attempt).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [
        { productId: pan!.id, requested: 101, available: 100 },
        { productId: pot!.id, requested: 999, available: 45 },
      ],
    });
    expect(await prisma.stock.findMany({ orderBy: [{ batchId: 'asc' }] })).toEqual(before);
  });

  it('gives the last items to only one of several parallel requests', async () => {
    const { id: locationId } = await warehouse();
    const { id: productId } = await productByCode('SK-0001');
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        prisma.$transaction((tx) => takeStock(tx, locationId, [{ productId, quantity: 100 }])),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason.code).toBe('INSUFFICIENT_STOCK');
    }
  });

  it('does not deadlock when requests list products in a different order', async () => {
    const { id: locationId } = await warehouse();
    const a = (await productByCode('SK-0001')).id;
    const b = (await productByCode('SK-0002')).id;
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        prisma.$transaction((tx) =>
          takeStock(
            tx,
            locationId,
            (i % 2 ? [a, b] : [b, a]).map((productId) => ({ productId, quantity: 1 })),
          ),
        ),
      ),
    );
  });
});

it('nextNumber does not repeat in parallel', async () => {
  const numbers = await Promise.all(
    Array.from({ length: 5 }, () => prisma.$transaction((tx) => nextNumber(tx, 'receipt'))),
  );
  expect(numbers.sort()).toEqual(['П-0004', 'П-0005', 'П-0006', 'П-0007', 'П-0008']);
});

describe('database constraints', () => {
  it('refuses a negative stock, a second warehouse and a cashier without a shop', async () => {
    const stock = await prisma.stock.findFirstOrThrow();
    const where = { batchId_locationId: { batchId: stock.batchId, locationId: stock.locationId } };
    await expect(prisma.stock.update({ where, data: { quantity: -1 } })).rejects.toThrow();
    await expect(
      prisma.location.create({ data: { type: 'WAREHOUSE', name: 'Второй' } }),
    ).rejects.toThrow();
    await expect(
      prisma.user.create({ data: { name: 'x', login: 'x', passwordHash: 'x', role: 'CASHIER' } }),
    ).rejects.toThrow();
  });
});

describe('seed', () => {
  it('keeps stock equal to the sum of movements', async () => {
    const rows = await prisma.$queryRaw<unknown[]>`
      WITH moved AS (
        SELECT "batchId", "toLocationId" AS "locationId", "quantity" FROM "StockMovement"
        UNION ALL
        SELECT "batchId", "fromLocationId", -"quantity" FROM "StockMovement"
      ), expected AS (
        SELECT "batchId", "locationId", SUM("quantity") AS q FROM moved
        WHERE "locationId" IS NOT NULL GROUP BY 1, 2
      )
      SELECT * FROM expected e FULL JOIN "Stock" s USING ("batchId", "locationId")
      WHERE e.q IS DISTINCT FROM s."quantity"`;
    expect(rows).toEqual([]);
  });

  it('has orders in every status and links of every kind', async () => {
    const statuses = await prisma.order.groupBy({ by: ['status'] });
    expect(statuses).toHaveLength(4);
    expect(await prisma.orderLink.count()).toBe(4);
  });

  it('addStock adds to an existing row', async () => {
    const { batchId, locationId, quantity } = await prisma.stock.findFirstOrThrow();
    await prisma.$transaction((tx) => addStock(tx, locationId, [{ batchId, quantity: 5 }]));
    const row = await prisma.stock.findUniqueOrThrow({
      where: { batchId_locationId: { batchId, locationId } },
    });
    expect(row.quantity).toBe(quantity + 5);
  });
});
