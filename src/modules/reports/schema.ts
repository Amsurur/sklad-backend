import { z } from 'zod';
import { refSchema } from '../../lib/schemas.js';

export const dashboardQuery = z.object({
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Месяц в формате 2026-10')
    .optional()
    .describe('YYYY-MM, по умолчанию текущий'),
});

export const dashboardSchema = z.object({
  month: z.string(),
  income: z.object({ total: z.number(), shops: z.number(), wholesale: z.number() }),
  expenses: z.object({
    total: z.number(),
    purchases: z.number(),
    receiptExpenses: z.number(),
  }),
  balance: z.number().describe('Доходы − расходы'),
  profit: z.number().describe('Заработок на проданном товаре'),
  debt: z.object({ total: z.number(), debtorsCount: z.number().int() }).describe('На сегодня'),
  incomeByDay: z.array(z.object({ date: z.string(), shops: z.number(), wholesale: z.number() })),
  topProducts: z.array(
    z.object({ product: refSchema, quantity: z.number().int(), sum: z.number() }),
  ),
  newOrdersCount: z.number().int(),
  pendingReturnsCount: z.number().int(),
});
