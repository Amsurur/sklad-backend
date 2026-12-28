import { Prisma } from '@prisma/client';
import { AppError } from './errors.js';

type Money = Prisma.Decimal.Value;

/** Больше не помещается в колонку Decimal(12,2) */
const MAX_TOTAL = '9999999999.99';

/** Деньги для JSON: number с двумя знаками */
export function toNumber(value: Money | null | undefined): number {
  return new Prisma.Decimal(value ?? 0).toDecimalPlaces(2).toNumber();
}

export function sumMoney(values: Money[]): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((sum, v) => sum.plus(v), new Prisma.Decimal(0));
}

/** Сумма документа: количество × цена по всем строкам */
export function totalOf(items: { quantity: number; price: Money }[]): Prisma.Decimal {
  const total = sumMoney(items.map((i) => new Prisma.Decimal(i.price).times(i.quantity)));
  if (total.gt(MAX_TOTAL)) {
    throw AppError.validation([{ path: 'items', message: 'Слишком большая сумма' }]);
  }
  return total;
}

/**
 * Реальная цена: расходы прихода делятся между товарами пропорционально сумме
 * закупки, поэтому каждая цена растёт в одно и то же число раз.
 */
export function unitCost(
  purchasePrice: Money,
  purchaseTotal: Money,
  expenseTotal: Money,
): Prisma.Decimal {
  const price = new Prisma.Decimal(purchasePrice);
  return price.plus(price.times(expenseTotal).div(purchaseTotal)).toDecimalPlaces(4);
}

/** Строка документа для ответа */
export function toLine(item: {
  product: { id: string; name: string };
  quantity: number;
  price: Prisma.Decimal;
}) {
  return {
    product: { id: item.product.id, name: item.product.name },
    quantity: item.quantity,
    price: toNumber(item.price),
    sum: toNumber(item.price.times(item.quantity)),
  };
}
