// Контракт, по которому студенты делают frontend.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, hideLinkToken } from '../src/app.js';
import { PASSWORD, resetDb } from './helpers.js';

// ТЗ, раздел 6
const ADMIN = `
GET /products
POST /products
GET /products/{id}
PATCH /products/{id}
DELETE /products/{id}
GET /products/{id}/movements
GET /receipts
POST /receipts
GET /receipts/{id}
GET /shops
POST /shops
PATCH /shops/{id}
DELETE /shops/{id}
GET /cashiers
POST /cashiers
PATCH /cashiers/{id}
POST /shipments/transfer
GET /shipments/{id}
GET /wholesalers
POST /wholesalers
GET /wholesalers/{id}
PATCH /wholesalers/{id}
DELETE /wholesalers/{id}
GET /wholesalers/{id}/shipments
GET /wholesalers/{id}/payments
POST /wholesalers/{id}/payments
GET /order-links
POST /order-links
PATCH /order-links/{id}
GET /orders
GET /orders/{id}
POST /orders/{id}/ship
POST /orders/{id}/complete
POST /orders/{id}/cancel
GET /reports/dashboard
GET /batches
GET /shipments
GET /returns
POST /returns/{id}/approve
POST /returns/{id}/reject`;
const CASHIER = `
GET /pos/products
POST /pos/sales
GET /pos/sales
GET /pos/returns
POST /pos/returns`;
const OPEN = `
POST /auth/login
POST /auth/refresh
GET /public/order-links/{token}
POST /public/order-links/{token}/orders`;
const SIGNED_IN = `
POST /auth/logout
GET /auth/me`;
const lines = (text: string) => text.trim().split('\n');

let app: Awaited<ReturnType<typeof buildApp>>;
const tokens = { admin: '', kassa1: '' };

beforeAll(async () => {
  await resetDb();
  app = await buildApp({ rateLimit: false });
  for (const login of ['admin', 'kassa1'] as const) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login, password: PASSWORD },
    });
    tokens[login] = res.json().accessToken;
  }
});
afterAll(() => app.close());

const call = (endpoint: string, token?: string, payload?: object) => {
  const [method, path] = endpoint.split(' ') as ['GET' | 'POST' | 'PATCH' | 'DELETE', string];
  return app.inject({
    method,
    url: `/api/v1${path.replace('{id}', '00000000-0000-4000-8000-000000000000')}`,
    payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
};

describe('swagger', () => {
  it('describes exactly the endpoints of the spec', () => {
    const doc = app.swagger() as { paths: Record<string, Record<string, unknown>> };
    const actual = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path.replace('/api/v1', '')}`),
    );
    const expected = [ADMIN, CASHIER, OPEN, SIGNED_IN].flatMap(lines);
    expect(actual.sort()).toEqual(expected.sort());
  });

  it('marks every protected endpoint and only those', () => {
    const doc = app.swagger() as {
      paths: Record<string, Record<string, { security?: unknown }>>;
    };
    const open = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(([, operation]) => !operation.security)
        .map(([m]) => `${m.toUpperCase()} ${path.replace('/api/v1', '')}`),
    );
    expect(open.sort()).toEqual(lines(OPEN).sort());
  });

  it('names the responses and has no broken references', () => {
    const doc = app.swagger() as { components: { schemas: Record<string, unknown> } };
    const refs = [...JSON.stringify(doc).matchAll(/#\/components\/schemas\/(\w+)/g)].map(
      (m) => m[1],
    );
    expect(refs).toContain('ProductDetails');
    expect(refs).toContain('ApiError');
    expect(JSON.stringify(doc.components.schemas.Batch)).toContain('Реальная цена');
    expect(Object.keys(doc.components.schemas)).toEqual(expect.arrayContaining(refs));
  });

  it('never shows closed prices to a cashier or a wholesaler', () => {
    const doc = app.swagger() as { paths: Record<string, unknown> };
    const schemas = (app.swagger() as { components: { schemas: Record<string, unknown> } })
      .components.schemas;
    expect(Object.keys(doc.paths)).toContain('/api/v1/pos/products');
    for (const name of ['PosProduct', 'Sale', 'PublicLink', 'PublicOrder']) {
      expect(JSON.stringify(schemas[name])).not.toMatch(
        /unitCost|purchasePrice|wholesalePrice|warehouseQty/i,
      );
    }
  });
});

describe('roles', () => {
  it.each(lines(ADMIN))('%s is for the admin only', async (endpoint) => {
    expect((await call(endpoint)).statusCode).toBe(401);
    expect((await call(endpoint, tokens.kassa1)).statusCode).toBe(403);
    expect([200, 400, 404]).toContain((await call(endpoint, tokens.admin)).statusCode);
  });

  it.each(lines(CASHIER))('%s is for a cashier only', async (endpoint) => {
    expect((await call(endpoint)).statusCode).toBe(401);
    expect((await call(endpoint, tokens.admin)).statusCode).toBe(403);
    expect([200, 400, 404]).toContain((await call(endpoint, tokens.kassa1)).statusCode);
  });
});

describe('validation', () => {
  const id = '00000000-0000-4000-8000-000000000001';

  it('answers 404 for a receipt with an unknown product', async () => {
    const res = await call('POST /receipts', tokens.admin, {
      date: '2026-10-31',
      items: [{ productId: id, quantity: 120, purchasePrice: 6.4 }],
      expenses: [{ name: 'Карго', amount: 420 }],
    });
    expect(res.statusCode).toBe(404);
  });

  it('points at the exact row of a bad receipt', async () => {
    const res = await call('POST /receipts', tokens.admin, {
      date: '2999-01-01',
      items: [
        { productId: id, quantity: 1.5, purchasePrice: 6.4 },
        { productId: id, quantity: 1, purchasePrice: 0.001 },
      ],
      expenses: [],
    });
    const paths = res.json().error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining(['date', 'items.0.quantity', 'items.1.purchasePrice']),
    );
  });

  it('rejects the same product twice', async () => {
    const res = await call('POST /pos/sales', tokens.kassa1, {
      items: [
        { productId: id, quantity: 1 },
        { productId: id, quantity: 2 },
      ],
    });
    expect(res.json().error.details).toEqual([
      { path: 'items.1.productId', message: 'Этот товар уже добавлен' },
    ]);
  });

  it.each([
    ['+992 90 123 45 67', 201],
    ['901234567', 409],
    ['12345', 400],
    ['+7 900 123 45 67', 400],
  ])('phone %s gives %i', async (phone, status) => {
    const res = await call('POST /wholesalers', tokens.admin, { name: 'Тест', phone });
    expect(res.statusCode).toBe(status);
  });

  it('rejects an empty PATCH and broken JSON', async () => {
    expect((await call('PATCH /products/{id}', tokens.admin, {})).statusCode).toBe(400);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('protection', () => {
  it('limits login attempts per IP, even with a fake X-Forwarded-For', async () => {
    const limited = await buildApp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await limited.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'x-forwarded-for': `10.0.0.${i}` },
        payload: { login: 'nobody', password: 'wrong' },
      });
      statuses.push(res.statusCode);
      if (i === 10) expect(res.json().error.code).toBe('RATE_LIMITED');
    }
    expect(statuses).toEqual([...Array<number>(10).fill(401), 429]);
    await limited.close();
  });

  it('hides the link token in logs', () => {
    expect(hideLinkToken('/api/v1/public/order-links/abc_-1/orders?x=1')).toBe(
      '/api/v1/public/order-links/***/orders?x=1',
    );
  });

  it('allows only the configured frontend origin', async () => {
    const origin = async (value: string) =>
      (await app.inject({ url: '/health', headers: { origin: value } })).headers[
        'access-control-allow-origin'
      ];
    expect(await origin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(await origin('http://evil.example')).toBeUndefined();
  });
});
