// AppError: единственный способ для service сообщить об ожидаемой ошибке.
// Всё остальное считается неожиданной ошибкой 500.

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IN_USE'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_STATUS'
  | 'PAYMENT_EXCEEDS_DEBT'
  | 'LINK_EXPIRED'
  | 'LINK_DISABLED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface StockShortage {
  productId: string;
  requested: number;
  available: number;
}

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static unauthorized(message = 'Нужно войти в систему') {
    return new AppError(401, 'UNAUTHORIZED', message);
  }
  static invalidCredentials() {
    return new AppError(401, 'INVALID_CREDENTIALS', 'Неверный логин или пароль');
  }
  static forbidden() {
    return new AppError(403, 'FORBIDDEN', 'Нет доступа');
  }
  static notFound(message = 'Не найдено') {
    return new AppError(404, 'NOT_FOUND', message);
  }
  static validation(details: { path: string; message: string }[]) {
    return new AppError(400, 'VALIDATION_ERROR', 'Проверьте поля', details);
  }
  static inUse(message: string) {
    return new AppError(409, 'IN_USE', message);
  }
  static invalidStatus() {
    return new AppError(409, 'INVALID_STATUS', 'Статус уже изменился');
  }
  static paymentExceedsDebt(debt: number) {
    return new AppError(409, 'PAYMENT_EXCEEDS_DEBT', 'Оплата больше долга', { debt });
  }
  static linkExpired() {
    return new AppError(410, 'LINK_EXPIRED', 'Срок ссылки закончился');
  }
  static linkDisabled() {
    return new AppError(410, 'LINK_DISABLED', 'Ссылку отключили');
  }
  static insufficientStock(details: StockShortage[]) {
    return new AppError(409, 'INSUFFICIENT_STOCK', 'Не хватает товара', details);
  }
}

export function toEnvelope(code: ErrorCode, message: string, details?: unknown) {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}
