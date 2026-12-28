// Демо-данные. Все имена и телефоны вымышленные. Остатки проходят те же
// функции, что и в API, поэтому цифры сходятся.

import type { OrderStatus } from '@prisma/client';
import { nextNumber } from '../lib/numbers.js';
import type { Tx } from '../lib/prisma.js';
import { today } from '../lib/time.js';
import { createLinkToken } from '../lib/tokens.js';
import { shipOrderTx } from '../modules/orders/service.js';
import { insertSale } from '../modules/pos/service.js';
import { insertOrder } from '../modules/public/service.js';
import { insertReceipt } from '../modules/receipts/service.js';
import { insertTransfer } from '../modules/shipments/service.js';
import { insertPayment } from '../modules/wholesalers/service.js';

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

export interface SeedUsers {
  adminLogin: string;
  adminHash: string;
  cashierHash: string;
}

export async function seed(tx: Tx, users: SeedUsers): Promise<void> {
  await tx.location.create({ data: { type: 'WAREHOUSE', name: 'Склад' } });
  const shop1 = await tx.location.create({
    data: { type: 'SHOP', name: 'Магазин №1', address: 'ул. Примерная, 1' },
  });
  const shop2 = await tx.location.create({
    data: { type: 'SHOP', name: 'Магазин №2', address: 'ул. Примерная, 2' },
  });

  await tx.user.create({
    data: {
      name: 'Админ',
      login: users.adminLogin,
      passwordHash: users.adminHash,
      role: 'ADMIN',
    },
  });
  const cashier = (name: string, login: string, shopId: string) =>
    tx.user.create({
      data: { name, login, passwordHash: users.cashierHash, role: 'CASHIER', shopId },
    });
  const cashier1 = await cashier('Кассир Первый', 'kassa1', shop1.id);
  const cashier2 = await cashier('Кассир Второй', 'kassa2', shop2.id);

  // ─── Товары ──────────────────────────────────────────────────────────────
  const product = async (
    name: string,
    color: string | null,
    wholesalePrice: number,
    retailPrice: number,
  ) =>
    tx.product.create({
      data: { code: await nextNumber(tx, 'product'), name, color, wholesalePrice, retailPrice },
    });
  const pan = await product('Сковорода 28 см', 'чёрный', 10.5, 14);
  const thermos = await product('Термос 1 л', 'синий', 5.2, 7.5);
  const pot = await product('Кастрюля 5 л', 'серый', 15.8, 21);
  const kettle = await product('Чайник 2 л', 'красный', 11, 15.5);
  const knives = await product('Набор ножей', null, 9.4, 13);
  const lunchbox = await product('Ланчбокс', 'зелёный', 3.1, 4.9);
  type Product = typeof pan;

  // ─── Приходы ─────────────────────────────────────────────────────────────
  const receipt = (
    at: Date,
    items: [Product, quantity: number, purchasePrice: number][],
    expenses: [name: string, amount: number][],
  ) =>
    insertReceipt(
      tx,
      {
        date: today(at),
        items: items.map(([{ id }, quantity, purchasePrice]) => ({
          productId: id,
          quantity,
          purchasePrice,
        })),
        expenses: expenses.map(([name, amount]) => ({ name, amount })),
      },
      at,
    );
  // Контрольный пример из ТЗ: 7.91, 3.83 и 12.11
  await receipt(
    daysFromNow(-40),
    [
      [pan, 120, 6.4],
      [thermos, 200, 3.1],
      [pot, 60, 9.8],
    ],
    [
      ['Карго', 420],
      ['Погрузка-разгрузка', 45],
    ],
  );
  await receipt(
    daysFromNow(-20),
    [
      [kettle, 80, 6.9],
      [knives, 100, 5.6],
    ],
    [['Карго', 190]],
  );
  await receipt(
    daysFromNow(-5),
    [
      [pan, 60, 6.8],
      [lunchbox, 150, 1.7],
    ],
    [['Карго', 110]],
  );

  // ─── Передача в магазины ─────────────────────────────────────────────────
  const toItems = (items: [Product, number][]) =>
    items.map(([{ id }, quantity]) => ({ productId: id, quantity }));
  const transfer = (shopId: string, items: [Product, number][], at: Date) =>
    insertTransfer(tx, { shopId, items: toItems(items) }, at);
  await transfer(
    shop1.id,
    [
      [pan, 40],
      [thermos, 50],
      [kettle, 20],
      [knives, 25],
    ],
    daysFromNow(-15),
  );
  await transfer(
    shop2.id,
    [
      [pot, 15],
      [thermos, 30],
    ],
    daysFromNow(-14),
  );

  // ─── Продажи ─────────────────────────────────────────────────────────────
  const sale = (cashier: typeof cashier1, items: [Product, number][], at: Date) =>
    insertSale(tx, cashier, { items: toItems(items) }, at);
  for (let day = 12; day >= 0; day -= 1) {
    const at = daysFromNow(-day);
    await sale(
      cashier1,
      [
        [pan, 1 + (day % 3)],
        [thermos, 1 + (day % 2)],
      ],
      at,
    );
    if (day % 3 === 0) await sale(cashier1, [[kettle, 1]], at);
    if (day % 2 === 0) await sale(cashier2, [[pot, 1]], at);
  }

  // ─── Оптовики ────────────────────────────────────────────────────────────
  const wholesaler = (name: string, phone: string, shopName: string, city: string) =>
    tx.wholesaler.create({ data: { name, phone, shopName, city } });
  const debtor = await wholesaler('Оптовик Первый', '+992000000001', 'Посуда 1', 'Душанбе');
  const paid = await wholesaler('Оптовик Второй', '+992000000002', 'Посуда 2', 'Худжанд');
  const fresh = await wholesaler('Оптовик Третий', '+992000000003', 'Посуда 3', 'Бохтар');
  type Wholesaler = typeof debtor;

  // ─── Ссылки ──────────────────────────────────────────────────────────────
  const link = (
    options: { wholesalerId?: string; expiresAt?: Date; isActive?: boolean },
    products: Product[],
  ) =>
    tx.orderLink.create({
      data: {
        ...options,
        token: createLinkToken(),
        createdAt: daysFromNow(-12),
        items: {
          create: products.map((p) => ({ productId: p.id, price: p.wholesalePrice })),
        },
      },
    });
  const personal = await link({ wholesalerId: debtor.id, expiresAt: daysFromNow(30) }, [
    pan,
    thermos,
    pot,
    kettle,
  ]);
  const open = await link({}, [pan, thermos, knives, lunchbox]);
  await link({ wholesalerId: paid.id, expiresAt: daysFromNow(-1) }, [pan, pot]);
  await link({ wholesalerId: fresh.id, isActive: false }, [kettle]);

  // ─── Заказы ──────────────────────────────────────────────────────────────
  const order = async (
    { name, phone }: Wholesaler,
    token: string,
    status: OrderStatus,
    items: [Product, number][],
    at: Date,
  ) => {
    const { id } = await insertOrder(tx, token, { name, phone, items: toItems(items) }, at);
    if (status === 'SHIPPED' || status === 'COMPLETED') await shipOrderTx(tx, id, at);
    await tx.order.update({ where: { id }, data: { status } });
  };
  // 420 + 208 = 628 $, оплачено 200 $, долг 428 $
  await order(
    debtor,
    personal.token,
    'SHIPPED',
    [
      [pan, 40],
      [thermos, 40],
    ],
    daysFromNow(-9),
  );
  // 188 $, оплачено полностью
  await order(paid, open.token, 'COMPLETED', [[knives, 20]], daysFromNow(-8));
  await order(fresh, open.token, 'CANCELLED', [[lunchbox, 500]], daysFromNow(-3));
  await order(
    fresh,
    open.token,
    'NEW',
    [
      [lunchbox, 60],
      [knives, 10],
    ],
    daysFromNow(-1),
  );
  // Больше, чем есть на складе: чтобы проверить INSUFFICIENT_STOCK
  await order(debtor, personal.token, 'NEW', [[pot, 100]], daysFromNow(0));

  await insertPayment(tx, debtor.id, { amount: 200 }, daysFromNow(-6));
  await insertPayment(tx, paid.id, { amount: 188 }, daysFromNow(-7));

  // Один запрос на возврат ждёт решения
  const item = await tx.saleItem.findFirstOrThrow({
    where: { productId: kettle.id, sale: { cashierId: cashier1.id } },
  });
  await tx.returnRequest.create({
    data: { saleItemId: item.id, cashierId: cashier1.id, quantity: 1, reason: 'Не подошёл цвет' },
  });
}
