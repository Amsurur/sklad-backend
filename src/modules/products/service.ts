import { Prisma, type Product } from '@prisma/client';
import type { z } from 'zod';
import { lockForDelete, refuseIfUsed } from '../../lib/alive.js';
import { AppError } from '../../lib/errors.js';
import { toNumber } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { pageArgs, toPage, type PageQuery } from '../../lib/pagination.js';
import { containsText, prisma } from '../../lib/prisma.js';
import { batchInclude, toBatch } from '../batches/service.js';
import type {
  movementSchema,
  productDetailsSchema,
  productInput,
  productPatch,
  productSchema,
} from './schema.js';

type ProductDto = z.input<typeof productSchema>;

export const productSearch = (search?: string): Prisma.ProductWhereInput =>
  search
    ? {
        OR: [{ name: containsText(search) }, { code: containsText(search) }],
      }
    : {};

/** Добавляет к товарам остатки и последнюю реальную цену */
async function withStock(products: Product[]): Promise<ProductDto[]> {
  if (products.length === 0) return [];
  const ids = Prisma.join(products.map((p) => Prisma.sql`${p.id}::uuid`));

  const [quantities, costs] = await Promise.all([
    prisma.$queryRaw<{ productId: string; warehouse: number; shops: number }[]>`
      SELECT b."productId",
        COALESCE(SUM(s."quantity") FILTER (WHERE l."type" = 'WAREHOUSE'), 0)::int AS warehouse,
        COALESCE(SUM(s."quantity") FILTER (WHERE l."type" = 'SHOP'), 0)::int AS shops
      FROM "Stock" s
      JOIN "Batch" b ON b."id" = s."batchId"
      JOIN "Location" l ON l."id" = s."locationId"
      WHERE b."productId" IN (${ids})
      GROUP BY b."productId"`,
    prisma.$queryRaw<{ productId: string; unitCost: Prisma.Decimal }[]>`
      SELECT DISTINCT ON (b."productId") b."productId", b."unitCost"
      FROM "Batch" b
      JOIN "Receipt" r ON r."id" = b."receiptId"
      WHERE b."productId" IN (${ids})
      ORDER BY b."productId", b."date" DESC, r."createdAt" DESC`,
  ]);
  const quantity = new Map(quantities.map((q) => [q.productId, q]));
  const cost = new Map(costs.map((c) => [c.productId, c.unitCost]));

  return products.map((p) => {
    const lastUnitCost = cost.get(p.id);
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      color: p.color,
      wholesalePrice: toNumber(p.wholesalePrice),
      retailPrice: toNumber(p.retailPrice),
      warehouseQty: quantity.get(p.id)?.warehouse ?? 0,
      shopsQty: quantity.get(p.id)?.shops ?? 0,
      lastUnitCost: lastUnitCost ? toNumber(lastUnitCost) : null,
    };
  });
}

async function withStockOne(product: Product): Promise<ProductDto> {
  const [dto] = await withStock([product]);
  return dto!;
}

export async function listProducts(query: PageQuery & { search?: string | undefined }) {
  const rows = await prisma.product.findMany({
    where: { ...productSearch(query.search), deletedAt: null },
    ...pageArgs(query),
  });
  const { items, nextCursor } = toPage(rows, query.limit);
  return { items: await withStock(items), nextCursor };
}

export async function createProduct(input: z.output<typeof productInput>): Promise<ProductDto> {
  const product = await prisma.$transaction(async (tx) =>
    tx.product.create({
      data: {
        ...input,
        color: input.color || null,
        code: await nextNumber(tx, 'product'),
      },
    }),
  );
  return withStockOne(product);
}

export async function updateProduct(
  id: string,
  patch: z.output<typeof productPatch>,
): Promise<ProductDto> {
  const { color, ...rest } = patch;
  const product = await prisma.product.update({
    where: { id, deletedAt: null },
    data: { ...rest, ...(color === undefined ? {} : { color: color || null }) },
  });
  return withStockOne(product);
}

export async function deleteProduct(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockForDelete(tx, 'Product', id, 'Товар не найден');
    const newOrders = await tx.orderItem.count({
      where: { productId: id, order: { status: 'NEW' } },
    });
    const pendingReturns = await tx.returnRequest.count({
      where: { saleItem: { productId: id }, status: 'PENDING' },
    });
    // Остаток читаем последним: отмена или возврат могли закончиться только что
    const inStock = await tx.stock.count({
      where: { batch: { productId: id }, quantity: { gt: 0 } },
    });
    refuseIfUsed([
      [inStock > 0, 'товар есть на складе или в магазине'],
      [newOrders > 0, 'товар есть в новом заказе'],
      [pendingReturns > 0, 'есть запрос на возврат без решения'],
    ]);

    // Без прихода не бывает ни накладных, ни продаж
    const { _count: used } = await tx.product.findUniqueOrThrow({
      where: { id },
      select: { _count: { select: { batches: true, linkItems: true, orderItems: true } } },
    });
    if (used.batches + used.linkItems + used.orderItems === 0) {
      await tx.product.delete({ where: { id } });
    } else {
      await tx.product.update({ where: { id }, data: { deletedAt: new Date() } });
    }
  });
}

export async function getProduct(id: string): Promise<z.input<typeof productDetailsSchema>> {
  const product = await prisma.product.findUnique({ where: { id, deletedAt: null } });
  if (!product) throw AppError.notFound();

  const [dto, batches, shops] = await Promise.all([
    withStockOne(product),
    prisma.batch.findMany({
      where: { productId: id },
      include: batchInclude,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    }),
    prisma.$queryRaw<{ id: string; name: string; quantity: number }[]>`
      SELECT l."id", l."name", SUM(s."quantity")::int AS quantity
      FROM "Stock" s
      JOIN "Batch" b ON b."id" = s."batchId"
      JOIN "Location" l ON l."id" = s."locationId"
      WHERE b."productId" = ${id}::uuid AND l."type" = 'SHOP' AND l."deletedAt" IS NULL
      GROUP BY l."id"
      ORDER BY l."name"`,
  ]);
  return {
    ...dto,
    batches: batches.map(toBatch),
    shops: shops.map(({ quantity, ...shop }) => ({ shop, quantity })),
  };
}

export async function listMovements(productId: string, query: PageQuery) {
  const product = await prisma.product.findUnique({
    where: { id: productId, deletedAt: null },
    select: { id: true },
  });
  if (!product) throw AppError.notFound();
  const rows = await prisma.stockMovement.findMany({
    where: { productId },
    include: {
      batch: { select: { number: true } },
      fromLocation: { select: { name: true } },
      toLocation: { select: { name: true } },
    },
    ...pageArgs(query),
  });
  const movements = rows.map((m): z.input<typeof movementSchema> => ({
    id: m.id,
    createdAt: m.createdAt.toISOString(),
    type: m.type,
    batchNumber: m.batch.number,
    from: m.fromLocation?.name ?? null,
    to: m.toLocation?.name ?? null,
    quantity: m.quantity,
  }));
  return toPage(movements, query.limit);
}
