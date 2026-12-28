import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { today } from '../src/lib/time.js';
import { PASSWORD, smallWorld, type App } from './helpers.js';

let app: App;
let w: Awaited<ReturnType<typeof smallWorld>>;
beforeAll(async () => {
  app = await buildApp({ rateLimit: false });
});
beforeEach(async () => {
  w = await smallWorld(app);
});
afterAll(() => app.close());

const transfer = (quantity: number, productId = w.pan.id) =>
  w.api('POST /shipments/transfer', w.admin, {
    shopId: w.shop.id,
    items: [{ productId, quantity }],
  });
const sell = (quantity: number, extra = {}) =>
  w.api('POST /pos/sales', w.cashier, { items: [{ productId: w.pan.id, quantity, ...extra }] });
const stock = async () => {
  const { body } = await w.api(`GET /products/${w.pan.id}`, w.admin);
  return [body.warehouseQty, body.shopsQty];
};

describe('transfer', () => {
  it('moves stock and creates an invoice at the retail price', async () => {
    const { status, body } = await transfer(4);
    expect(status).toBe(201);
    expect(body).toMatchObject({
      number: 'Н-0001',
      type: 'TRANSFER',
      recipient: { name: 'Магазин' },
      total: 60,
      orderId: null,
      items: [{ quantity: 4, price: 15, sum: 60 }],
    });
    expect(await stock()).toEqual([6, 4]);
  });

  it('refuses more than the stock and changes nothing', async () => {
    const { status, body } = await transfer(11);
    expect(status).toBe(409);
    expect(body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [{ productId: w.pan.id, requested: 11, available: 10 }],
    });
    expect(await stock()).toEqual([10, 0]);
    expect((await w.api('GET /shipments', w.admin)).body.items).toEqual([]);
    // Номер не потерян
    expect((await transfer(1)).body.number).toBe('Н-0001');
  });
});

describe('cash desk', () => {
  it('sells at the server price and ignores a price from the client', async () => {
    await transfer(5);
    const { status, body } = await sell(2, { price: 0.01 });
    expect(status).toBe(201);
    expect(body).toMatchObject({ total: 30, items: [{ price: 15, sum: 30, returnableQty: 2 }] });
    expect(await stock()).toEqual([5, 3]);
  });

  it('shows only its own shop, also with zero stock, and no closed prices', async () => {
    await transfer(1);
    await sell(1);
    const res = await w.api('GET /pos/products', w.cashier);
    expect(res.body.items).toEqual([
      { id: w.pan.id, code: 'SK-0001', name: 'Сковорода', color: null, quantity: 0, price: 15 },
    ]);
  });

  it('cannot sell what lies only in the warehouse or another shop', async () => {
    const other = await w.create('/shops', { name: 'Другой' });
    const items = [{ productId: w.pan.id, quantity: 5 }];
    await w.create('/shipments/transfer', { shopId: other.id, items });
    const { status, body } = await sell(1);
    expect([status, body.error.details[0].available]).toEqual([409, 0]);
  });

  it('sells the last item once in five parallel requests', async () => {
    await transfer(1);
    const results = await Promise.all(Array.from({ length: 5 }, () => sell(1)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await stock()).toEqual([9, 0]);
  });

  it('lists only own sales of the day in Dushanbe time', async () => {
    await transfer(5);
    const { body: sale } = await sell(1);
    await w.create('/cashiers', {
      name: 'Второй',
      login: 'kassa2',
      password: PASSWORD,
      shopId: w.shop.id,
    });
    const list = async (query = '', token = w.cashier) =>
      (await w.api(`GET /pos/sales${query}`, token)).body.items;
    expect(await list()).toHaveLength(1);
    expect(await list('', await w.login('kassa2'))).toEqual([]);

    // 19:30 UTC это уже следующий день в Душанбе
    const createdAt = new Date('2026-10-30T19:30:00Z');
    await prisma.sale.update({ where: { id: sale.id }, data: { createdAt } });
    expect(await list('?date=2026-10-30')).toEqual([]);
    expect(await list('?date=2026-10-31')).toHaveLength(1);
  });
});

describe('returns', () => {
  const ask = (saleItemId: string, quantity: number, token = w.cashier) =>
    w.api('POST /pos/returns', token, { saleItemId, quantity, reason: 'Брак' });
  let saleItemId: string;
  beforeEach(async () => {
    await transfer(5);
    saleItemId = (await sell(3)).body.items[0].id;
  });

  it('approve puts goods back into the shop once', async () => {
    const { status, body } = await ask(saleItemId, 2);
    expect(status).toBe(201);
    expect(body).toMatchObject({ status: 'PENDING', sum: 30, cashier: { name: 'Кассир' } });
    expect(await stock()).toEqual([5, 2]);

    const approve = () => w.api(`POST /returns/${body.id}/approve`, w.admin);
    const results = await Promise.all([approve(), approve()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stock()).toEqual([5, 4]);
    expect((await w.api(`POST /returns/${body.id}/reject`, w.admin)).status).toBe(409);
  });

  it('counts pending requests, but not rejected ones', async () => {
    const first = (await ask(saleItemId, 2)).body;
    const tooMany = await ask(saleItemId, 2);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.details[0].path).toBe('quantity');

    await w.api(`POST /returns/${first.id}/reject`, w.admin);
    expect((await ask(saleItemId, 3)).status).toBe(201);
    expect(await stock()).toEqual([5, 2]);
  });

  it('parallel requests cannot exceed the sold quantity', async () => {
    const results = await Promise.all([ask(saleItemId, 2), ask(saleItemId, 2), ask(saleItemId, 2)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400, 400]);
  });

  it('a cashier of another shop cannot see or return the sale', async () => {
    const shop = await w.create('/shops', { name: 'Другой' });
    const cashier = { name: 'Чужой', login: 'other', password: PASSWORD, shopId: shop.id };
    await w.create('/cashiers', cashier);
    const token = await w.login('other');
    expect((await ask(saleItemId, 1, token)).status).toBe(404);
    await ask(saleItemId, 1);
    expect((await w.api('GET /pos/returns', token)).body.items).toEqual([]);
    expect((await w.api('GET /pos/returns', w.cashier)).body.items).toHaveLength(1);
    const pending = await w.api('GET /returns?status=PENDING', w.admin);
    expect(pending.body.items).toHaveLength(1);
  });

  it('returns goods to the batches they came from', async () => {
    await w.create('/receipts', {
      date: today(),
      items: [{ productId: w.pan.id, quantity: 5, purchasePrice: 8 }],
      expenses: [],
    });
    await transfer(10);
    const big = (await sell(12)).body.items[0].id;
    const request = (await ask(big, 12)).body;
    await w.api(`POST /returns/${request.id}/approve`, w.admin);
    const wrong = await prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM "SaleItemBatch" WHERE "saleItemId" = ${big}::uuid
      AND "returnedQuantity" <> "quantity"`;
    expect(wrong).toEqual([]);
    expect(await stock()).toEqual([0, 12]);
  });
});
