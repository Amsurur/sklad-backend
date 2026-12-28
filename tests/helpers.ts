import type { buildApp } from '../src/app.js';
import { hashPassword } from '../src/lib/password.js';
import { prisma } from '../src/lib/prisma.js';
import { today } from '../src/lib/time.js';
import { seed } from '../src/prisma/seed-data.js';

export const PASSWORD = 'test-password-1';

async function truncate() {
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => t.name).join(', ')} CASCADE`);
}

/** Очищает тестовую базу и заполняет её данными из seed */
export async function resetDb() {
  await truncate();
  const hash = await hashPassword(PASSWORD);
  await prisma.$transaction(
    (tx) => seed(tx, { adminLogin: 'admin', adminHash: hash, cashierHash: hash }),
    { timeout: 60_000 },
  );
}

export type App = Awaited<ReturnType<typeof buildApp>>;

/** HTTP-клиент: api('GET /products', token, body) */
export function client(app: App) {
  return async (endpoint: string, token?: string, payload?: object) => {
    const [method, path] = endpoint.split(' ') as ['GET' | 'POST' | 'PATCH' | 'DELETE', string];
    const res = await app.inject({
      method,
      url: `/api/v1${path}`,
      payload,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: res.statusCode, body: res.body ? res.json() : null, text: res.body };
  };
}

/**
 * Маленькая база с простыми числами: 2 товара, приход, магазин с кассиром.
 * Закупка 100, расходы 20, поэтому реальная цена на 20% выше закупочной.
 */
export async function smallWorld(app: App) {
  await truncate();
  const passwordHash = await hashPassword(PASSWORD);
  await prisma.location.create({ data: { type: 'WAREHOUSE', name: 'Склад' } });
  await prisma.user.create({
    data: { name: 'Админ', login: 'admin', passwordHash, role: 'ADMIN' },
  });

  const api = client(app);
  const login = async (name: string): Promise<string> =>
    (await api('POST /auth/login', undefined, { login: name, password: PASSWORD })).body
      .accessToken;
  const admin = await login('admin');
  const create = async (path: string, body: object) => {
    const res = await api(`POST ${path}`, admin, body);
    if (res.status !== 201) throw new Error(`${path}: ${res.text}`);
    return res.body;
  };

  const pan = await create('/products', { name: 'Сковорода', wholesalePrice: 10, retailPrice: 15 });
  const pot = await create('/products', { name: 'Кастрюля', wholesalePrice: 6, retailPrice: 9 });
  const receipt = await create('/receipts', {
    date: today(),
    items: [
      { productId: pan.id, quantity: 10, purchasePrice: 6 },
      { productId: pot.id, quantity: 10, purchasePrice: 4 },
    ],
    expenses: [{ name: 'Карго', amount: 20 }],
  });
  const shop = await create('/shops', { name: 'Магазин' });
  await create('/cashiers', {
    name: 'Кассир',
    login: 'kassa',
    password: PASSWORD,
    shopId: shop.id,
  });
  return { api, admin, create, login, cashier: await login('kassa'), pan, pot, receipt, shop };
}
