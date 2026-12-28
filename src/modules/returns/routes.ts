import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf, pageQuery } from '../../lib/schemas.js';
import { returnInput, returnSchema, returnsQuery } from './schema.js';
import * as service from './service.js';

const tags = ['Возвраты'];
const security = [{ bearerAuth: [] }];

export const returnsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/returns',
    {
      schema: {
        tags,
        security,
        summary: 'Запросы на возврат',
        querystring: returnsQuery,
        response: { 200: listOf(returnSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listReturns(request.query),
  );

  for (const [action, status, summary] of [
    ['approve', 'APPROVED', 'Разрешить возврат'],
    ['reject', 'REJECTED', 'Отказать в возврате'],
  ] as const) {
    app.post(
      `/returns/:id/${action}`,
      {
        schema: {
          tags,
          security,
          summary,
          description: 'Только из статуса PENDING.',
          params: idParams,
          response: {
            200: returnSchema,
            ...authErrors,
            ...errors(400, 404, [409, 'INVALID_STATUS']),
          },
        },
      },
      (request) => service.decideReturn(request.params.id, status),
    );
  }
};

export const posReturnsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/pos/returns',
    {
      schema: {
        tags,
        security,
        summary: 'Свои запросы на возврат',
        querystring: pageQuery,
        response: { 200: listOf(returnSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listReturns(request.query, request.user.id),
  );

  app.post(
    '/pos/returns',
    {
      schema: {
        tags,
        security,
        summary: 'Попросить возврат',
        description: 'Товар вернётся в остаток магазина после разрешения админа.',
        body: returnInput,
        response: { 201: returnSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createReturn(request.user, request.body)),
  );
};
