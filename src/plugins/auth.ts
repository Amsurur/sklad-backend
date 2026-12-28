// Кто делает запрос. Пользователь читается из базы при каждом запросе, поэтому
// отключённый кассир теряет доступ сразу, а не когда истечёт access token.

import fp from 'fastify-plugin';
import type { FastifyRequest } from 'fastify';
import type { Role } from '@prisma/client';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { verifyAccessToken } from '../lib/tokens.js';

export interface AuthUser {
  id: string;
  role: Role;
  shopId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Есть только на routes с `authenticate` или `requireRole` */
    user: AuthUser;
  }
}

export async function authenticate(request: FastifyRequest): Promise<void> {
  const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
  const userId = scheme === 'Bearer' && token ? verifyAccessToken(token) : null;
  if (!userId) throw AppError.unauthorized();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, shopId: true, isActive: true },
  });
  if (!user?.isActive) throw AppError.unauthorized();
  request.user = { id: user.id, role: user.role, shopId: user.shopId };
}

/** Хук onRequest: вход и нужная роль. Срабатывает до проверки тела запроса. */
export function requireRole(role: Role) {
  return async (request: FastifyRequest): Promise<void> => {
    await authenticate(request);
    if (request.user.role !== role) throw AppError.forbidden();
  };
}

export default fp(async (app) => {
  app.decorateRequest('user');
});
