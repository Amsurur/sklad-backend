import { Prisma, type Wholesaler } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { toNumber } from '../../lib/money.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { containsText, prisma, type Tx } from '../../lib/prisma.js';
import { listShipments } from '../shipments/service.js';
import type {
  paymentInput,
  paymentSchema,
  wholesalerInput,
  wholesalerPatch,
  wholesalerSchema,
} from './schema.js';

type WholesalerDto = z.input<typeof wholesalerSchema>;

/** Суммы накладных и оплат. Долг нигде не хранится, а всегда считается отсюда. */
async function totals(tx: Tx, ids: string[]) {
  const where = { wholesalerId: { in: ids } };
  const [shipped, paid] = await Promise.all([
    tx.shipment.groupBy({ by: ['wholesalerId'], where, _sum: { total: true } }),
    tx.payment.groupBy({ by: ['wholesalerId'], where, _sum: { amount: true } }),
  ]);
  const zero = new Prisma.Decimal(0);
  return (id: string) => {
    const shippedTotal = shipped.find((s) => s.wholesalerId === id)?._sum.total ?? zero;
    const paidTotal = paid.find((p) => p.wholesalerId === id)?._sum.amount ?? zero;
    return { shippedTotal, paidTotal, debt: shippedTotal.minus(paidTotal) };
  };
}

async function toWholesalers(rows: Wholesaler[]): Promise<WholesalerDto[]> {
  const ids = rows.map((w) => w.id);
  const [totalsOf, orders] = await Promise.all([
    totals(prisma, ids),
    prisma.order.groupBy({
      by: ['wholesalerId'],
      where: { wholesalerId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const ordersCount = new Map(orders.map((o) => [o.wholesalerId, o._count._all]));
  return rows.map((w) => {
    const { shippedTotal, paidTotal, debt } = totalsOf(w.id);
    return {
      id: w.id,
      name: w.name,
      phone: w.phone,
      shopName: w.shopName,
      city: w.city,
      address: w.address,
      shippedTotal: toNumber(shippedTotal),
      paidTotal: toNumber(paidTotal),
      debt: toNumber(debt),
      ordersCount: ordersCount.get(w.id) ?? 0,
    };
  });
}

async function toWholesaler(row: Wholesaler): Promise<WholesalerDto> {
  const [dto] = await toWholesalers([row]);
  return dto!;
}

async function findWholesaler(id: string): Promise<Wholesaler> {
  const row = await prisma.wholesaler.findUnique({ where: { id } });
  if (!row) throw AppError.notFound('Оптовик не найден');
  return row;
}

export async function listWholesalers(query: PageQuery & { search?: string | undefined }) {
  const contains = containsText(query.search ?? '');
  const rows = await prisma.wholesaler.findMany({
    where: query.search
      ? { OR: [{ name: contains }, { phone: contains }, { shopName: contains }] }
      : {},
    ...pageArgs(query),
  });
  const { items, nextCursor } = toPage(rows, query.limit);
  return { items: await toWholesalers(items), nextCursor };
}

export async function createWholesaler(input: z.output<typeof wholesalerInput>) {
  return toWholesaler(
    await prisma.wholesaler.create({
      data: {
        name: input.name,
        phone: input.phone,
        shopName: input.shopName || null,
        city: input.city || null,
        address: input.address || null,
      },
    }),
  );
}

export const getWholesaler = async (id: string) => toWholesaler(await findWholesaler(id));

export async function updateWholesaler(id: string, patch: z.output<typeof wholesalerPatch>) {
  // Пустая строка очищает необязательное поле
  const optional = (value: string | undefined) => (value === undefined ? undefined : value || null);
  return toWholesaler(
    await prisma.wholesaler.update({
      where: { id },
      data: {
        name: patch.name,
        phone: patch.phone,
        shopName: optional(patch.shopName),
        city: optional(patch.city),
        address: optional(patch.address),
      },
    }),
  );
}

export async function listWholesalerShipments(id: string, query: PageQuery) {
  await findWholesaler(id);
  return listShipments(query, id);
}

export async function listPayments(id: string, query: PageQuery) {
  await findWholesaler(id);
  const rows = await prisma.payment.findMany({ where: { wholesalerId: id }, ...pageArgs(query) });
  return toPage(rows.map(toPayment), query.limit);
}

const toPayment = (p: {
  id: string;
  amount: Prisma.Decimal;
  createdAt: Date;
}): z.input<typeof paymentSchema> => ({
  id: p.id,
  amount: toNumber(p.amount),
  createdAt: p.createdAt.toISOString(),
});

export async function insertPayment(
  tx: Tx,
  wholesalerId: string,
  { amount }: z.output<typeof paymentInput>,
  at = new Date(),
) {
  // Блокировка оптовика: две оплаты сразу не превысят долг
  const locked = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "Wholesaler" WHERE "id" = ${wholesalerId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw AppError.notFound('Оптовик не найден');

  const { debt } = (await totals(tx, [wholesalerId]))(wholesalerId);
  if (debt.lt(amount)) throw AppError.paymentExceedsDebt(toNumber(debt));
  return tx.payment.create({ data: { wholesalerId, amount, createdAt: at } });
}

export async function createPayment(id: string, input: z.output<typeof paymentInput>) {
  return toPayment(await prisma.$transaction((tx) => insertPayment(tx, id, input)));
}
