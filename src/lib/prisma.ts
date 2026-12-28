import { PrismaClient, type Prisma } from '@prisma/client';

export const prisma = new PrismaClient({
  // Параллельные списания одного товара ждут друг друга
  transactionOptions: { maxWait: 5_000, timeout: 15_000 },
});

/** Клиент внутри transaction */
export type Tx = Prisma.TransactionClient;

/** Поиск по части строки. Prisma не экранирует % и _, поэтому делаем это сами. */
export const containsText = (search: string) => ({
  contains: search.replace(/[\\%_]/g, '\\$&'),
  mode: 'insensitive' as const,
});
