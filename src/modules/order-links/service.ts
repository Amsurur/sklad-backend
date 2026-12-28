import type { OrderLink, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { findProducts } from '../../lib/stock.js';
import { createLinkToken } from '../../lib/tokens.js';
import type { orderLinkInput, orderLinkSchema } from './schema.js';

/** Истёкшую ссылку нельзя включить, поэтому EXPIRED важнее, чем DISABLED */
export function linkStatus(link: Pick<OrderLink, 'expiresAt' | 'isActive'>) {
  if (link.expiresAt && link.expiresAt <= new Date()) return 'EXPIRED';
  return link.isActive ? 'ACTIVE' : 'DISABLED';
}

const include = {
  wholesaler: { select: { id: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.OrderLinkInclude;

function toLink(
  link: Prisma.OrderLinkGetPayload<{ include: typeof include }>,
): z.input<typeof orderLinkSchema> {
  return {
    id: link.id,
    token: link.token,
    wholesaler: link.wholesaler,
    itemsCount: link._count.items,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    status: linkStatus(link),
    createdAt: link.createdAt.toISOString(),
  };
}

export async function listLinks(query: PageQuery) {
  const rows = await prisma.orderLink.findMany({ include, ...pageArgs(query) });
  return toPage(rows.map(toLink), query.limit);
}

export async function createLink(input: z.output<typeof orderLinkInput>) {
  const { wholesalerId, expiresAt, items } = input;
  await findProducts(
    prisma,
    items.map((i) => i.productId),
  );
  if (wholesalerId && !(await prisma.wholesaler.findUnique({ where: { id: wholesalerId } }))) {
    throw AppError.notFound('Оптовик не найден');
  }
  return toLink(
    await prisma.orderLink.create({
      data: {
        token: createLinkToken(),
        wholesalerId: wholesalerId ?? null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        items: { create: items },
      },
      include,
    }),
  );
}

export async function setLinkActive(id: string, isActive: boolean) {
  return toLink(await prisma.orderLink.update({ where: { id }, data: { isActive }, include }));
}
