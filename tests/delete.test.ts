// DELETE: без истории запись стирается, с историей скрывается, с остатком,
// долгом или новым заказом удалить нельзя.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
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

const PHONE = '+992900000001';
const remove = (path: string) => w.api(`DELETE ${path}`, w.admin);
const list = async (path: string): Promise<{ id: string }[]> =>
  (await w.api(`GET ${path}`, w.admin)).body.items;
const ids = async (path: string) => (await list(path)).map((row) => row.id);
const refused = (res: { status: number; body: { error: { code: string; message: string } } }) => {
  expect([res.status, res.body.error.code]).toEqual([409, 'IN_USE']);
  return res.body.error.message;
};

const transfer = (quantity: number) =>
  w.create('/shipments/transfer', {
    shopId: w.shop.id,
    items: [{ productId: w.pan.id, quantity }],
  });
const sell = (quantity: number) =>
  w.api('POST /pos/sales', w.cashier, { items: [{ productId: w.pan.id, quantity }] });
const link = (wholesalerId?: string) =>
  w.create('/order-links', { wholesalerId, items: [{ productId: w.pan.id, price: 8 }] });
const order = async (token: string, quantity = 1) => {
  const res = await w.api(`POST /public/order-links/${token}/orders`, undefined, {
    name: 'Клиент',
    phone: PHONE,
    items: [{ productId: w.pan.id, quantity }],
  });
  const newest = (await w.api('GET /orders', w.admin)).body.items[0];
  return { res, id: newest?.id as string };
};
/** Весь товар уходит в магазин и продаётся */
const sellOut = async () => {
  await transfer(10);
  expect((await sell(10)).status).toBe(201);
};
const disableCashier = async () => {
  const [cashier] = await list('/cashiers');
  await w.api(`PATCH /cashiers/${cashier!.id}`, w.admin, { isActive: false });
  return cashier!.id;
};

describe('products', () => {
  it('erases a product that was never used', async () => {
    const { id } = await w.create('/products', { name: 'Б', wholesalePrice: 1, retailPrice: 2 });
    const res = await remove(`/products/${id}`);
    expect([res.status, res.text]).toEqual([204, '']);
    expect(await prisma.product.count({ where: { id } })).toBe(0);
    expect((await remove(`/products/${id}`)).status).toBe(404);
  });

  it('refuses while the product is in stock', async () => {
    expect(refused(await remove(`/products/${w.pan.id}`))).toContain('товар есть на складе');
    expect(await ids('/products')).toContain(w.pan.id);
  });

  it('refuses while the product is in a new order', async () => {
    const { token } = await link();
    await order(token);
    await sellOut();
    expect(refused(await remove(`/products/${w.pan.id}`))).toBe(
      'Нельзя удалить: товар есть в новом заказе',
    );
  });

  it('refuses while a return waits for a decision', async () => {
    await transfer(10);
    const sale = (await sell(10)).body;
    const back = { saleItemId: sale.items[0].id, quantity: 1, reason: 'Брак' };
    expect((await w.api('POST /pos/returns', w.cashier, back)).status).toBe(201);
    expect(refused(await remove(`/products/${w.pan.id}`))).toContain('возврат');
  });

  it('hides a sold out product everywhere, but keeps documents and sums', async () => {
    const { token } = await link();
    await sellOut();
    const before = (await w.api('GET /reports/dashboard', w.admin)).body;
    expect((await remove(`/products/${w.pan.id}`)).status).toBe(204);

    expect(await ids('/products')).toEqual([w.pot.id]);
    for (const path of ['', '/movements']) {
      expect((await w.api(`GET /products/${w.pan.id}${path}`, w.admin)).status).toBe(404);
    }
    expect((await w.api(`PATCH /products/${w.pan.id}`, w.admin, { name: 'x' })).status).toBe(404);
    expect((await w.api('GET /pos/products', w.cashier)).body.items).toEqual([]);
    expect((await w.api(`GET /public/order-links/${token}`)).body.items).toEqual([]);
    expect((await order(token)).res.status).toBe(400);
    expect((await sell(1)).status).toBe(404);

    const receipt = await w.api(`GET /receipts/${w.receipt.id}`, w.admin);
    expect(receipt.body.itemsCount).toBe(2);
    expect(receipt.text).toContain('Сковорода');
    expect((await w.api('GET /reports/dashboard', w.admin)).body).toEqual(before);
  });

  it('does not take back a product that was deleted', async () => {
    await transfer(10);
    const sale = (await sell(10)).body;
    await remove(`/products/${w.pan.id}`);
    const { items } = (await w.api('GET /pos/sales', w.cashier)).body;
    expect(items[0].items[0]).toMatchObject({ returnableQty: 0 });
    const back = { saleItemId: sale.items[0].id, quantity: 1, reason: 'Брак' };
    expect((await w.api('POST /pos/returns', w.cashier, back)).status).toBe(404);
  });

  it('never loses goods when a receipt and DELETE come together', async () => {
    const { id } = await w.create('/products', { name: 'Б', wholesalePrice: 1, retailPrice: 2 });
    const [receipt, deleted] = await Promise.all([
      w.api('POST /receipts', w.admin, {
        date: '2026-01-01',
        items: [{ productId: id, quantity: 5, purchasePrice: 1 }],
        expenses: [],
      }),
      remove(`/products/${id}`),
    ]);
    expect([
      [201, 409],
      [404, 204],
    ]).toContainEqual([receipt.status, deleted.status]);
  });
});

describe('shops', () => {
  it('erases an empty shop, and only once', async () => {
    const { id } = await w.create('/shops', { name: 'Пустой' });
    const both = await Promise.all([remove(`/shops/${id}`), remove(`/shops/${id}`)]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 404]);
    expect(await prisma.location.count({ where: { id } })).toBe(0);
  });

  it('never deletes the warehouse', async () => {
    const { id } = await prisma.location.findFirstOrThrow({ where: { type: 'WAREHOUSE' } });
    expect((await remove(`/shops/${id}`)).status).toBe(404);
    expect(await prisma.location.count({ where: { id, deletedAt: null } })).toBe(1);
  });

  it('refuses with goods or an active cashier, and names every reason', async () => {
    await transfer(1);
    const message = refused(await remove(`/shops/${w.shop.id}`));
    expect(message).toContain('в магазине есть товар');
    expect(message).toContain('отключите кассиров');
  });

  it('hides a shop with history, and its cashier cannot be enabled there', async () => {
    await sellOut();
    const shipment = (await list('/shipments'))[0]!;
    const cashierId = await disableCashier();
    expect((await remove(`/shops/${w.shop.id}`)).status).toBe(204);

    expect(await ids('/shops')).toEqual([]);
    expect((await w.api(`PATCH /shops/${w.shop.id}`, w.admin, { name: 'x' })).status).toBe(404);
    const items = [{ productId: w.pot.id, quantity: 1 }];
    const sent = await w.api('POST /shipments/transfer', w.admin, { shopId: w.shop.id, items });
    expect(sent.status).toBe(404);
    const cashier = { name: 'Б', login: 'new', password: PASSWORD, shopId: w.shop.id };
    expect((await w.api('POST /cashiers', w.admin, cashier)).status).toBe(404);

    const path = `PATCH /cashiers/${cashierId}`;
    expect((await w.api(path, w.admin, { isActive: true })).status).toBe(404);
    const other = await w.create('/shops', { name: 'Другой' });
    const moved = await w.api(path, w.admin, { isActive: true, shopId: other.id });
    expect([moved.status, moved.body.shop.name]).toEqual([200, 'Другой']);

    const old = await w.api(`GET /shipments/${shipment.id}`, w.admin);
    expect(old.body.recipient.name).toBe('Магазин');
    expect((await w.api('GET /reports/dashboard', w.admin)).body.income.shops).toBe(150);
  });
});

describe('wholesalers', () => {
  const add = () => w.create('/wholesalers', { name: 'Оптовик', phone: PHONE });

  it('erases a wholesaler without orders and links', async () => {
    const { id } = await add();
    expect((await remove(`/wholesalers/${id}`)).status).toBe(204);
    expect(await prisma.wholesaler.count({ where: { id } })).toBe(0);
  });

  it('refuses with a new order, then with a debt, and hides after the payment', async () => {
    const { id } = await add();
    const { token } = await link(id);
    const { id: orderId } = await order(token, 2);
    const path = `/wholesalers/${id}`;
    expect(refused(await remove(path))).toBe('Нельзя удалить: есть новый заказ');

    await w.api(`POST /orders/${orderId}/ship`, w.admin);
    expect(refused(await remove(path))).toBe('Нельзя удалить: у оптовика есть долг');

    await w.create(`${path}/payments`, { amount: 16 });
    expect((await remove(path)).status).toBe(204);
    expect(await ids('/wholesalers')).toEqual([]);
    for (const end of ['', '/shipments', '/payments']) {
      expect((await w.api(`GET ${path}${end}`, w.admin)).status).toBe(404);
    }
    expect((await w.api(`POST ${path}/payments`, w.admin, { amount: 1 })).status).toBe(404);
    expect((await w.api(`GET /orders/${orderId}`, w.admin)).status).toBe(200);
  });

  it('turns off personal links for good', async () => {
    const { id } = await add();
    const personal = await link(id);
    await remove(`/wholesalers/${id}`);
    const { status, body } = await w.api(`GET /public/order-links/${personal.token}`);
    expect([status, body.error.code]).toEqual([410, 'LINK_DISABLED']);
    const enable = await w.api(`PATCH /order-links/${personal.id}`, w.admin, { isActive: true });
    expect(enable.status).toBe(404);
    const items = [{ productId: w.pan.id, price: 8 }];
    const fresh = await w.api('POST /order-links', w.admin, { wholesalerId: id, items });
    expect(fresh.status).toBe(404);
  });

  it('comes back with the same phone: by hand or with a new order', async () => {
    const { id } = await add();
    await link(id);
    await remove(`/wholesalers/${id}`);
    const again = await w.create('/wholesalers', { name: 'Новое имя', phone: PHONE });
    expect([again.id, again.name]).toEqual([id, 'Новое имя']);
    const twice = await w.api('POST /wholesalers', w.admin, { name: 'x', phone: PHONE });
    expect(twice.status).toBe(409);

    await remove(`/wholesalers/${id}`);
    const { token } = await link();
    expect((await order(token)).res.status).toBe(201);
    expect(await ids('/wholesalers')).toEqual([id]);
  });
});

it('the browser may send DELETE from the frontend', async () => {
  const res = await app.inject({
    method: 'OPTIONS',
    url: '/api/v1/products/1',
    headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'DELETE' },
  });
  expect(res.headers['access-control-allow-methods']).toContain('DELETE');
});
