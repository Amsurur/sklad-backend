// Общие части API-контракта.

import './zod-messages.js';
import { z } from 'zod';

// ─── Поля запросов ───────────────────────────────────────────────────────────

export const MAX_MONEY = 1_000_000;

/** Строка без символа NUL: Postgres его не принимает */
const stringSchema = z
  .string()
  .trim()
  .refine((value) => !value.includes('\0'), 'Недопустимый символ');

// К нижнему регистру: Postgres отдаёт uuid именно так, и мы сравниваем их как строки
export const idSchema = z.uuid().toLowerCase();
export const nameSchema = stringSchema.min(1).max(120);
export const textSchema = stringSchema.max(200);
export const searchSchema = stringSchema.max(100);
export const dateSchema = z.iso
  .date()
  .refine((date) => date >= '2000-01-01', 'Слишком старая дата')
  .describe('YYYY-MM-DD');
/** Цена или сумма больше нуля, максимум два знака после запятой */
export const moneySchema = z.number().positive().max(MAX_MONEY).multipleOf(0.01);
export const quantitySchema = z.number().int().positive().max(1_000_000);

/** Телефон Таджикистана. Принимает пробелы и скобки, отдаёт +992XXXXXXXXX. */
export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value, ctx) => {
    const match = /^(?:\+?992)?(\d{9})$/.exec(value.replace(/[\s()-]/g, ''));
    if (match) return `+992${match[1]}`;
    ctx.addIssue({ code: 'custom', message: 'Телефон в формате +992 и 9 цифр' });
    return z.NEVER;
  });

export const qtyItemSchema = z.object({ productId: idSchema, quantity: quantitySchema });

/** Непустой список позиций, где каждый товар встречается один раз */
export function uniqueItems<T extends z.ZodType<{ productId: string }>>(item: T) {
  return z
    .array(item)
    .min(1)
    .max(200)
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach(({ productId }, index) => {
        if (seen.has(productId)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'productId'],
            message: 'Этот товар уже добавлен',
          });
        }
        seen.add(productId);
      });
    });
}

/** Для PATCH: все поля необязательные, но хотя бы одно должно быть */
export function patchOf<T extends z.core.$ZodShape>(schema: z.ZodObject<T>) {
  return schema.partial().refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Нужно передать хотя бы одно поле',
  });
}

export const idParams = z.object({ id: idSchema });

export const pageQuery = z.object({
  cursor: idSchema.optional().describe('nextCursor из прошлого ответа'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const searchQuery = pageQuery.extend({ search: searchSchema.optional() });

// ─── Части ответов ───────────────────────────────────────────────────────────

export const refSchema = z.object({ id: z.string(), name: z.string() });

export const lineSchema = z.object({
  product: refSchema,
  quantity: z.number().int(),
  price: z.number(),
  sum: z.number(),
});

export const listOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

const ERROR_CODES = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  410: 'LINK_EXPIRED, LINK_DISABLED',
  429: 'RATE_LIMITED',
} as const;

type ErrorStatus = keyof typeof ERROR_CODES;

/**
 * Ответы с ошибками для Swagger. Коды, отличные от обычных, передаются явно:
 * errors(404, [409, 'INSUFFICIENT_STOCK']).
 */
export function errors(...list: (ErrorStatus | [ErrorStatus, string])[]) {
  return Object.fromEntries(
    list.map((entry) => {
      const [status, codes] = Array.isArray(entry) ? entry : [entry, ERROR_CODES[entry]];
      return [
        status,
        { description: codes, content: { 'application/json': { schema: errorSchema } } },
      ];
    }),
  );
}

/** Ошибки, общие для всех endpoints с входом */
export const authErrors = errors(401, 403);
