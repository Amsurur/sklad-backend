// Удаление товаров, магазинов и оптовиков. Запись с историей не стирается, а
// получает deletedAt, чтобы старые документы и суммы не менялись.

import { Prisma } from '@prisma/client';
import { AppError } from './errors.js';
import type { Tx } from './prisma.js';

type Table = 'Product' | 'Location' | 'Wholesaler';

async function lockRows(tx: Tx, table: Table, ids: string[], mode: string): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM ${Prisma.raw(`"${table}"`)}
    WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND "deletedAt" IS NULL
    ORDER BY "id"
    ${Prisma.raw(mode)}`;
  return new Set(rows.map((row) => row.id));
}

/**
 * Какие из записей не удалены. До конца transaction их нельзя удалить, поэтому
 * новый документ не может сослаться на запись, которую удаляют в этот же момент.
 */
export const keepAlive = (tx: Tx, table: Table, ids: string[]) =>
  lockRows(tx, table, ids, 'FOR KEY SHARE');

/** Блокирует запись перед удалением: ждёт документы, которые её уже используют */
export async function lockForDelete(tx: Tx, table: Table, id: string, notFound: string) {
  if (!(await lockRows(tx, table, [id], 'FOR UPDATE')).has(id)) throw AppError.notFound(notFound);
}

/** 409 с понятной причиной, если хотя бы одно условие выполнено */
export function refuseIfUsed(reasons: [used: boolean, message: string][]): void {
  const active = reasons.filter(([used]) => used).map(([, message]) => message);
  if (active.length > 0) throw AppError.inUse(`Нельзя удалить: ${active.join(', ')}`);
}
