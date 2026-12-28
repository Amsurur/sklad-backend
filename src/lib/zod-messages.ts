// Тексты ошибок на русском: frontend показывает их под полями формы.

import { z } from 'zod';

function tooSmall(origin: string, minimum: number | bigint, inclusive?: boolean): string {
  if (origin === 'string') {
    return minimum === 1 ? 'Обязательное поле' : `Минимум символов: ${minimum}`;
  }
  if (origin === 'array') return `Минимум позиций: ${minimum}`;
  return `Должно быть ${inclusive ? 'не меньше' : 'больше'} ${minimum}`;
}

function tooBig(origin: string, maximum: number | bigint): string {
  if (origin === 'string') return `Максимум символов: ${maximum}`;
  if (origin === 'array') return `Максимум позиций: ${maximum}`;
  return `Должно быть не больше ${maximum}`;
}

z.config({
  customError: (issue) => {
    if (issue.input === undefined || issue.input === null) return 'Обязательное поле';
    switch (issue.code) {
      case 'invalid_type':
        if (issue.expected === 'int') return 'Нужно целое число';
        if (issue.expected === 'number') return 'Нужно число';
        return 'Неверный тип значения';
      case 'too_small':
        return tooSmall(issue.origin, issue.minimum, issue.inclusive);
      case 'too_big':
        return tooBig(issue.origin, issue.maximum);
      case 'not_multiple_of':
        return 'Не больше двух знаков после запятой';
      case 'invalid_format':
        return 'Неверный формат';
      case 'invalid_value':
        return `Допустимые значения: ${issue.values.join(', ')}`;
      default:
        return undefined;
    }
  },
});
