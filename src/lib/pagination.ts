export interface PageQuery {
  cursor?: string | undefined;
  limit: number;
}

/** Параметры для Prisma findMany. На одну запись больше, чтобы узнать, есть ли ещё. */
export function pageArgs({ cursor, limit }: PageQuery) {
  return {
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  };
}

/** Отрезает лишнюю запись и ставит nextCursor */
export function toPage<T extends { id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}
