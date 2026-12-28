import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errors } from '../../lib/schemas.js';
import { authenticate } from '../../plugins/auth.js';
import { authResponseSchema, loginBody, refreshBody, tokensSchema, userSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Auth'];
const security = [{ bearerAuth: [] }];

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Войти',
        body: loginBody,
        response: { 200: authResponseSchema, ...errors(400, [401, 'INVALID_CREDENTIALS'], 429) },
      },
    },
    (request) => service.login(request.body),
  );

  app.post(
    '/auth/refresh',
    {
      schema: {
        tags,
        summary: 'Обменять refresh token на новую пару',
        description: 'Старый refresh token после этого не работает.',
        body: refreshBody,
        response: { 200: tokensSchema, ...errors(400, 401) },
      },
    },
    (request) => service.refresh(request.body.refreshToken),
  );

  app.post(
    '/auth/logout',
    {
      onRequest: authenticate,
      schema: {
        tags,
        security,
        summary: 'Выйти',
        body: refreshBody,
        response: { 204: z.null().describe('Готово'), ...errors(400, 401) },
      },
    },
    async (request, reply) => {
      await service.logout(request.user.id, request.body.refreshToken);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      onRequest: authenticate,
      schema: {
        tags,
        security,
        summary: 'Текущий пользователь',
        response: { 200: userSchema, ...errors(401) },
      },
    },
    (request) => service.getMe(request.user.id),
  );
};
