import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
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

describe('products', () => {
  it('shows stock, last real price and batches', async () => {
    const { body } = await w.api(`GET /products/${w.pan.id}`, w.admin);
    expect(body).toMatchObject({
      code: 'SK-0001',
      color: null,
      warehouseQty: 10,
      shopsQty: 0,
      lastUnitCost: 7.2,
      batches: [{ number: 'П-0001-1', quantity: 10, purchasePrice: 6, unitCost: 7.2 }],
      shops: [],
    });
  });

  it('has no real price before the first receipt', async () => {
    const fresh = await w.create('/products', { name: 'Новый', wholesalePrice: 1, retailPrice: 2 });
    expect(fresh).toMatchObject({ warehouseQty: 0, lastUnitCost: null });
  });

  it('searches by name and code, and does not treat % as a wildcard', async () => {
    const names = async (q: string) =>
      (await w.api(`GET /products?search=${encodeURIComponent(q)}`, w.admin)).body.items.map(
        (p: { name: string }) => p.name,
      );
    expect(await names('сков')).toEqual(['Сковорода']);
    expect(await names('sk-0002')).toEqual(['Кастрюля']);
    expect(await names('%')).toEqual([]);
  });

  it('pages through the whole list without gaps', async () => {
    for (let i = 0; i < 5; i += 1) {
      await w.create('/products', { name: `Товар ${i}`, wholesalePrice: 1, retailPrice: 2 });
    }
    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const { body } = await w.api(
        `GET /products?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
        w.admin,
      );
      seen.push(...body.items.map((p: { code: string }) => p.code));
      cursor = body.nextCursor;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  it('PATCH changes only the given fields and clears the color', async () => {
    const path = `PATCH /products/${w.pan.id}`;
    await w.api(path, w.admin, { color: 'синий' });
    const { body } = await w.api(path, w.admin, { retailPrice: 16, color: '' });
    expect(body).toMatchObject({ name: 'Сковорода', retailPrice: 16, color: null });
  });

  it('a new price does not change old documents', async () => {
    const items = [{ productId: w.pan.id, quantity: 1 }];
    const shipment = await w.create('/shipments/transfer', { shopId: w.shop.id, items });
    await w.api(`PATCH /products/${w.pan.id}`, w.admin, { retailPrice: 99 });
    const { body } = await w.api(`GET /shipments/${shipment.id}`, w.admin);
    expect(body.items[0].price).toBe(15);
  });
});

describe('receipts', () => {
  it('matches the control example of the spec', async () => {
    const third = await w.create('/products', {
      name: 'Чайник',
      wholesalePrice: 1,
      retailPrice: 2,
    });
    const receipt = await w.create('/receipts', {
      date: today(),
      items: [
        { productId: w.pan.id, quantity: 120, purchasePrice: 6.4 },
        { productId: w.pot.id, quantity: 200, purchasePrice: 3.1 },
        { productId: third.id, quantity: 60, purchasePrice: 9.8 },
      ],
      expenses: [
        { name: 'Карго', amount: 420 },
        { name: 'Погрузка', amount: 45 },
      ],
    });
    expect(receipt).toMatchObject({
      number: 'П-0002',
      itemsCount: 3,
      purchaseTotal: 1976,
      expenseTotal: 465,
      total: 2441,
    });
    expect(receipt.batches.map((b: { unitCost: number }) => b.unitCost)).toEqual([
      7.91, 3.83, 12.11,
    ]);
  });

  it('works without expenses', async () => {
    const receipt = await w.create('/receipts', {
      date: today(),
      items: [{ productId: w.pan.id, quantity: 1, purchasePrice: 6 }],
      expenses: [],
    });
    expect(receipt.batches[0].unitCost).toBe(6);
  });

  it('an unknown product or a huge total saves nothing', async () => {
    const send = (items: object[]) =>
      w.api('POST /receipts', w.admin, { date: today(), items, expenses: [] });
    const good = { productId: w.pan.id, quantity: 1, purchasePrice: 1 };
    const missing = { ...good, productId: '00000000-0000-4000-8000-000000000001' };
    expect((await send([good, missing])).status).toBe(404);
    expect((await send([{ ...good, quantity: 1e6, purchasePrice: 1e6 }])).status).toBe(400);
    const { body } = await w.api('GET /receipts', w.admin);
    expect(body.items).toHaveLength(1);
    expect((await w.api(`GET /products/${w.pan.id}`, w.admin)).body.warehouseQty).toBe(10);
  });

  it('accepts a product id in upper case', async () => {
    const res = await w.api('POST /shipments/transfer', w.admin, {
      shopId: w.shop.id,
      items: [{ productId: w.pan.id.toUpperCase(), quantity: 1 }],
    });
    expect(res.status).toBe(201);
  });
});

describe('shops and cashiers', () => {
  it('counts shop stock and month income', async () => {
    const items = [{ productId: w.pan.id, quantity: 4 }];
    await w.create('/shipments/transfer', { shopId: w.shop.id, items });
    await w.api('POST /pos/sales', w.cashier, { items: [{ ...items[0], quantity: 1 }] });
    const { body } = await w.api('GET /shops', w.admin);
    expect(body.items).toEqual([
      { id: w.shop.id, name: 'Магазин', address: null, stockQty: 3, monthIncome: 15 },
    ]);
  });

  it('never lets shop endpoints touch the warehouse', async () => {
    const { prisma } = await import('../src/lib/prisma.js');
    const { id } = await prisma.location.findFirstOrThrow({ where: { type: 'WAREHOUSE' } });
    expect((await w.api(`PATCH /shops/${id}`, w.admin, { name: 'x' })).status).toBe(404);
    const items = [{ productId: w.pan.id, quantity: 1 }];
    const res = await w.api('POST /shipments/transfer', w.admin, { shopId: id, items });
    expect(res.status).toBe(404);
  });

  it('refuses a taken login and an unknown shop', async () => {
    const cashier = { name: 'Б', login: 'KASSA', password: PASSWORD, shopId: w.shop.id };
    const taken = await w.api('POST /cashiers', w.admin, cashier);
    expect([taken.status, taken.body.error.code]).toEqual([409, 'CONFLICT']);
    const shopId = w.pan.id;
    const unknown = await w.api('POST /cashiers', w.admin, { ...cashier, login: 'new', shopId });
    expect(unknown.status).toBe(404);
  });

  it('never returns the password', async () => {
    const res = await w.api('GET /cashiers', w.admin);
    expect(res.body.items).toHaveLength(1);
    expect(res.text).not.toMatch(/password|argon2/i);
  });

  it('disabling closes access at once, a new password ends old sessions', async () => {
    const { body } = await w.api('GET /cashiers', w.admin);
    const path = `PATCH /cashiers/${body.items[0].id}`;
    const session = (
      await w.api('POST /auth/login', undefined, { login: 'kassa', password: PASSWORD })
    ).body;

    await w.api(path, w.admin, { password: 'another-password' });
    const refresh = await w.api('POST /auth/refresh', undefined, {
      refreshToken: session.refreshToken,
    });
    expect(refresh.status).toBe(401);
    expect(await w.login('kassa')).toBeUndefined();

    await w.api(path, w.admin, { isActive: false });
    expect((await w.api('GET /pos/products', w.cashier)).status).toBe(401);
  });

  it('cannot change the admin through the cashier endpoint', async () => {
    const admin = (await w.api('GET /auth/me', w.admin)).body;
    const res = await w.api(`PATCH /cashiers/${admin.id}`, w.admin, { isActive: false });
    expect(res.status).toBe(404);
  });
});
