// Ответы без входа. Не сообщают, есть ли такой клиент и сколько товара осталось.

import type { z } from 'zod';
import { keepAlive } from '../../lib/alive.js';
import { AppError } from '../../lib/errors.js';
import { toLine, toNumber, totalOf } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { linkStatus } from '../order-links/service.js';
import type { publicLinkSchema, publicOrderInput, publicOrderSchema } from './schema.js';

async function openLink(tx: Tx, token: string) {
  // Другие символы в token невозможны, до базы такой запрос не доходит
  const link = /^[\w-]+$/.test(token)
    ? await tx.orderLink.findUnique({
        where: { token },
        include: {
          items: {
            where: { product: { deletedAt: null } },
            include: { product: true },
            orderBy: { product: { name: 'asc' } },
          },
        },
      })
    : null;
  if (!link) throw AppError.notFound('Ссылка не найдена');

  const status = linkStatus(link);
  if (status === 'EXPIRED') throw AppError.linkExpired();
  if (status === 'DISABLED') throw AppError.linkDisabled();
  return link;
}

export async function getPublicLink(token: string): Promise<z.input<typeof publicLinkSchema>> {
  const link = await openLink(prisma, token);
  return {
    expiresAt: link.expiresAt?.toISOString() ?? null,
    items: link.items.map(({ product, price }) => ({
      productId: product.id,
      name: product.name,
      color: product.color,
      price: toNumber(price),
    })),
  };
}

export async function insertOrder(
  tx: Tx,
  token: string,
  { name, phone, items }: z.output<typeof publicOrderInput>,
  at = new Date(),
) {
  const link = await openLink(tx, token);
  // Пока заказ сохраняется, его товары и оптовика нельзя удалить
  if (link.wholesalerId && (await keepAlive(tx, 'Wholesaler', [link.wholesalerId])).size === 0) {
    throw AppError.linkDisabled();
  }
  const alive = await keepAlive(
    tx,
    'Product',
    items.map((i) => i.productId),
  );
  const offered = new Map(
    link.items.filter((i) => alive.has(i.productId)).map((i) => [i.productId, i]),
  );
  const unknown = items.flatMap(({ productId }, index) =>
    offered.has(productId)
      ? []
      : [{ path: `items.${index}.productId`, message: 'Этого товара нет в ссылке' }],
  );
  if (unknown.length > 0) throw AppError.validation(unknown);

  // Цена из ссылки, а не из запроса
  const lines = items.map((i) => ({ ...i, price: offered.get(i.productId)!.price }));
  const total = totalOf(lines);

  const wholesalerId =
    link.wholesalerId ??
    (
      await tx.wholesaler.upsert({
        where: { phone },
        create: { name, phone },
        // Удалённый оптовик снова заказал: он возвращается в список
        update: { deletedAt: null },
      })
    ).id;

  const order = await tx.order.create({
    data: {
      number: await nextNumber(tx, 'order'),
      linkId: link.id,
      wholesalerId,
      contactName: name,
      contactPhone: phone,
      total,
      createdAt: at,
      items: { create: lines },
    },
  });
  const publicOrder: z.input<typeof publicOrderSchema> = {
    number: order.number,
    total: toNumber(total),
    items: lines.map((l) => toLine({ ...l, product: offered.get(l.productId)!.product })),
  };
  return { id: order.id, publicOrder };
}

export async function createPublicOrder(token: string, input: z.output<typeof publicOrderInput>) {
  const { publicOrder } = await prisma.$transaction((tx) => insertOrder(tx, token, input));
  return publicOrder;
}
