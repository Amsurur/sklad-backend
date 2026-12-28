import type { Tx } from './prisma.js';

const PREFIX = { product: 'SK', receipt: 'П', shipment: 'Н', order: 'З' } as const;

/**
 * Следующий номер документа: П-0001, П-0002. Строка счётчика блокируется до
 * конца transaction, поэтому номера не повторяются и не пропускаются.
 */
export async function nextNumber(tx: Tx, kind: keyof typeof PREFIX): Promise<string> {
  const { value } = await tx.counter.upsert({
    where: { name: kind },
    create: { name: kind, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${PREFIX[kind]}-${String(value).padStart(4, '0')}`;
}
