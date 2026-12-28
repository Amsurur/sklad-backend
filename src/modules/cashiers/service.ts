import type { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { hashPassword } from '../../lib/password.js';
import { prisma } from '../../lib/prisma.js';
import { requireShop } from '../shops/service.js';
import type { cashierInput, cashierPatch, cashierSchema } from './schema.js';

type CashierDto = z.input<typeof cashierSchema>;

const select = {
  id: true,
  name: true,
  login: true,
  isActive: true,
  shop: { select: { id: true, name: true } },
} as const;

// В базе есть CHECK: у кассира всегда есть магазин
type Row = Omit<CashierDto, 'shop'> & { shop: CashierDto['shop'] | null };
const toCashier = (row: Row): CashierDto => ({ ...row, shop: row.shop! });

export async function listCashiers() {
  const rows = await prisma.user.findMany({
    where: { role: 'CASHIER' },
    select,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return { items: rows.map(toCashier), nextCursor: null };
}

export async function createCashier({ password, ...input }: z.output<typeof cashierInput>) {
  const passwordHash = await hashPassword(password);
  return prisma.$transaction(async (tx) => {
    await requireShop(tx, input.shopId);
    return toCashier(
      await tx.user.create({ data: { ...input, passwordHash, role: 'CASHIER' }, select }),
    );
  });
}

export async function updateCashier(
  id: string,
  { password, ...patch }: z.output<typeof cashierPatch>,
) {
  const passwordHash = password ? await hashPassword(password) : undefined;

  return prisma.$transaction(async (tx) => {
    // Через этот endpoint нельзя изменить админа
    const found = await tx.user.findFirst({
      where: { id, role: 'CASHIER' },
      select: { shopId: true },
    });
    if (!found) throw AppError.notFound();
    // Магазин отключённого кассира могли удалить: включить его там уже нельзя
    if (patch.shopId || patch.isActive) await requireShop(tx, patch.shopId ?? found.shopId!);

    const cashier = await tx.user.update({
      where: { id },
      data: { ...patch, passwordHash },
      select,
    });
    if (passwordHash || patch.isActive === false) {
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return toCashier(cashier);
  });
}
