// «Сегодня» и «месяц» считаются по времени Душанбе. Там всегда UTC+5, без
// перехода на летнее время.

import { Prisma } from '@prisma/client';

const HOUR = 60 * 60 * 1000;
const OFFSET = 5 * HOUR;

/** Дата в Душанбе, YYYY-MM-DD */
export function today(now = new Date()): string {
  return new Date(now.getTime() + OFFSET).toISOString().slice(0, 10);
}

export interface Range {
  gte: Date;
  lt: Date;
}

/** Границы дня YYYY-MM-DD в UTC */
export function dayRange(date: string): Range {
  const start = new Date(`${date}T00:00:00Z`).getTime() - OFFSET;
  return { gte: new Date(start), lt: new Date(start + 24 * HOUR) };
}

/** Границы месяца YYYY-MM в UTC */
export function monthRange(month: string): Range {
  const next = new Date(`${month}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return {
    gte: dayRange(`${month}-01`).gte,
    lt: dayRange(next.toISOString().slice(0, 10)).gte,
  };
}

/** Дата колонки @db.Date */
export const toDateOnly = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Условие «колонка внутри периода» для raw SQL. Время передаётся строкой без
 * зоны, чтобы результат не зависел от настройки timezone в Postgres.
 */
export function inRange(column: Prisma.Sql, { gte, lt }: Range): Prisma.Sql {
  const utc = (at: Date) => at.toISOString().slice(0, -1);
  return Prisma.sql`(${column} >= ${utc(gte)}::timestamp AND ${column} < ${utc(lt)}::timestamp)`;
}
