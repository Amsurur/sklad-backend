import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { today } from '../src/lib/time.js';
import { smallWorld, type App } from './helpers.js';

let app: App;
let w: Awaited<ReturnType<typeof smallWorld>>;
let link: { id: string; token: string };
beforeAll(async () => {
  app = await buildApp({ rateLimit: false });
});
beforeEach(async () => {
  w = await smallWorld(app);
  link = await w.create('/order-links', { items: [{ productId: w.pan.id, price: 9.5 }] });
});
afterAll(() => app.close());

const order = (quantity: number, options: { phone?: string; token?: string; name?: string } = {}) =>
  w.api(`POST /public/order-links/${options.token ?? link.token}/orders`, undefined, {
    name: options.name ?? 'Новый клиент',
    phone: options.phone ?? '90 123 45 67',
    items: [{ productId: w.pan.id, quantity }],
  });
const firstOrder = async () => (await w.api('GET /orders', w.admin)).body.items[0];
const act = (id: string, action: string) => w.api(`POST /orders/${id}/${action}`, w.admin);
const wholesalers = async () => (await w.api('GET /wholesalers', w.admin)).body.items;

describe('public link', () => {
  it('shows only products, names and link prices', async () => {
    const { status, body } = await w.api(`GET /public/order-links/${link.token}`);
    expect(status).toBe(200);
    expect(body).toEqual({
      expiresAt: null,
      items: [{ productId: w.pan.id, name: 'Сковорода', color: null, price: 9.5 }],
    });
  });

  it('gives a different code for an unknown, disabled and expired link', async () => {
    const both = async (token: string) => {
      const results = [await w.api(`GET /public/order-links/${token}`), await order(1, { token })];
      for (const r of results) expect(r.text).not.toContain('9.5');
      return results.map((r) => `${r.status} ${r.body.error.code}`);
    };
    expect(await both('unknown')).toEqual(['404 NOT_FOUND', '404 NOT_FOUND']);
    expect(await both('%00')).toEqual(['404 NOT_FOUND', '404 NOT_FOUND']);

    await w.api(`PATCH /order-links/${link.id}`, w.admin, { isActive: false });
    expect(await both(link.token)).toEqual(['410 LINK_DISABLED', '410 LINK_DISABLED']);

    const expiresAt = new Date(Date.now() - 1000);
    await prisma.orderLink.update({ where: { id: link.id }, data: { expiresAt } });
    expect(await both(link.token)).toEqual(['410 LINK_EXPIRED', '410 LINK_EXPIRED']);
    const { body } = await w.api('GET /order-links', w.admin);
    expect(body.items[0].status).toBe('EXPIRED');
  });

  it('refuses a product that is not in the link', async () => {
    const res = await w.api(`POST /public/order-links/${link.token}/orders`, undefined, {
      name: 'Клиент',
      phone: '901234567',
      items: [{ productId: w.pot.id, quantity: 1 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('items.0.productId');
  });

  it('refuses control characters instead of failing', async () => {
    expect((await order(1, { name: 'a\0b' })).status).toBe(400);
  });
});

describe('orders', () => {
  it('uses the link price and creates the wholesaler once', async () => {
    const { status, body } = await order(3);
    expect(status).toBe(201);
    expect(body).toMatchObject({ number: 'З-0001', total: 28.5 });
    await order(1, { phone: '+992 (90) 123-45-67', name: 'Другое имя' });
    expect(await wholesalers()).toMatchObject([
      { name: 'Новый клиент', phone: '+992901234567', ordersCount: 2, debt: 0 },
    ]);
  });

  it('a personal link always belongs to its wholesaler', async () => {
    const owner = await w.create('/wholesalers', { name: 'Хозяин', phone: '900000001' });
    const items = [{ productId: w.pan.id, price: 9 }];
    const { token } = await w.create('/order-links', { wholesalerId: owner.id, items });
    await order(1, { token, phone: '900000002' });
    expect((await firstOrder()).wholesaler.id).toBe(owner.id);
    expect(await wholesalers()).toHaveLength(1);
  });

  it('ship writes off stock, creates an invoice and a debt', async () => {
    await order(3);
    const { id } = await firstOrder();
    const { status, body } = await act(id, 'ship');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: 'SHIPPED',
      shipment: { number: 'Н-0001' },
      items: [{ quantity: 3, price: 9.5, warehouseQty: 7 }],
    });
    const invoice = (await w.api(`GET /shipments/${body.shipment.id}`, w.admin)).body;
    expect(invoice).toMatchObject({ type: 'ORDER', total: 28.5, orderId: id });
    expect(await wholesalers()).toMatchObject([{ shippedTotal: 28.5, debt: 28.5 }]);
  });

  it('two parallel ships write off once', async () => {
    await order(3);
    const { id } = await firstOrder();
    const results = await Promise.all([act(id, 'ship'), act(id, 'ship')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const { body } = await w.api(`GET /products/${w.pan.id}`, w.admin);
    expect(body.warehouseQty).toBe(7);
  });

  it('stays NEW when the stock is short, and can be shipped later', async () => {
    await order(12);
    const { id } = await firstOrder();
    const res = await act(id, 'ship');
    expect(res.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [{ requested: 12, available: 10 }],
    });
    expect((await firstOrder()).status).toBe('NEW');
    await w.create('/receipts', {
      date: today(),
      items: [{ productId: w.pan.id, quantity: 2, purchasePrice: 6 }],
      expenses: [],
    });
    expect((await act(id, 'ship')).status).toBe(200);
  });

  it('allows only the transitions of the spec', async () => {
    await order(1);
    await order(1);
    const [a, b] = (await w.api('GET /orders?status=NEW', w.admin)).body.items;
    const codes: number[] = [];
    for (const [id, action] of [
      [a.id, 'complete'],
      [a.id, 'ship'],
      [a.id, 'cancel'],
      [a.id, 'complete'],
      [a.id, 'complete'],
      [b.id, 'cancel'],
      [b.id, 'ship'],
    ]) {
      codes.push((await act(id, action)).status);
    }
    expect(codes).toEqual([409, 200, 409, 200, 409, 200, 409]);
  });
});

describe('payments', () => {
  let id: string;
  const pay = (amount: number) => w.api(`POST /wholesalers/${id}/payments`, w.admin, { amount });
  beforeEach(async () => {
    await order(3);
    await act((await firstOrder()).id, 'ship');
    id = (await wholesalers())[0].id;
  });

  it('reduces the debt and refuses more than the debt', async () => {
    expect((await pay(8.5)).status).toBe(201);
    const { status, body } = await pay(20.01);
    expect([status, body.error.code, body.error.details]).toEqual([
      409,
      'PAYMENT_EXCEEDS_DEBT',
      { debt: 20 },
    ]);
    expect((await pay(20)).status).toBe(201);
    expect(await wholesalers()).toMatchObject([{ paidTotal: 28.5, debt: 0 }]);
    expect((await w.api(`GET /wholesalers/${id}/payments`, w.admin)).body.items).toHaveLength(2);
    expect((await w.api(`GET /wholesalers/${id}/shipments`, w.admin)).body.items).toHaveLength(1);
  });

  it('two parallel payments cannot exceed the debt', async () => {
    const results = await Promise.all([pay(20), pay(20)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

it('dashboard matches a calculation by hand', async () => {
  const items = [
    { productId: w.pan.id, quantity: 5 },
    { productId: w.pot.id, quantity: 5 },
  ];
  await w.create('/shipments/transfer', { shopId: w.shop.id, items });
  const sale = await w.api('POST /pos/sales', w.cashier, {
    items: [
      { productId: w.pan.id, quantity: 2 },
      { productId: w.pot.id, quantity: 1 },
    ],
  });
  const saleItemId = sale.body.items.find(
    (i: { product: { id: string } }) => i.product.id === w.pan.id,
  ).id;
  const request = { saleItemId, quantity: 1, reason: 'Брак' };
  const { body: approved } = await w.api('POST /pos/returns', w.cashier, request);
  await w.api(`POST /returns/${approved.id}/approve`, w.admin);
  await w.api('POST /pos/returns', w.cashier, request);
  await order(3);
  await act((await firstOrder()).id, 'ship');
  await order(1);
  const [{ id }] = await wholesalers();
  await w.api(`POST /wholesalers/${id}/payments`, w.admin, { amount: 8.5 });

  const { body } = await w.api('GET /reports/dashboard', w.admin);
  // Продажи 2×15 + 9 = 39, возврат −15, опт 3×9.5 = 28.5.
  // Себестоимость: 2×7.2 + 4.8 − 7.2 + 3×7.2 = 33.6
  expect(body).toMatchObject({
    month: today().slice(0, 7),
    income: { total: 52.5, shops: 24, wholesale: 28.5 },
    expenses: { total: 120, purchases: 100, receiptExpenses: 20 },
    balance: -67.5,
    profit: 18.9,
    debt: { total: 20, debtorsCount: 1 },
    topProducts: [
      { product: { id: w.pan.id }, quantity: 4, sum: 43.5 },
      { product: { id: w.pot.id }, quantity: 1, sum: 9 },
    ],
    newOrdersCount: 1,
    pendingReturnsCount: 1,
  });
  expect(body.incomeByDay.at(-1)).toEqual({ date: today(), shops: 24, wholesale: 28.5 });
  expect(body.incomeByDay).toHaveLength(Number(today().slice(8)));

  const past = (await w.api('GET /reports/dashboard?month=2026-02', w.admin)).body;
  expect(past).toMatchObject({ income: { total: 0 }, balance: 0, profit: 0, debt: { total: 20 } });
  expect(past.incomeByDay).toHaveLength(28);
});
