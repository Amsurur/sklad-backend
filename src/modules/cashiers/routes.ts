import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf } from '../../lib/schemas.js';
import { cashierInput, cashierPatch, cashierSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Кассиры'];
const security = [{ bearerAuth: [] }];

export const cashiersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/cashiers',
    {
      schema: {
        tags,
        security,
        summary: 'Все кассиры',
        response: { 200: listOf(cashierSchema), ...authErrors },
      },
    },
    () => service.listCashiers(),
  );

  app.post(
    '/cashiers',
    {
      schema: {
        tags,
        security,
        summary: 'Создать кассира',
        body: cashierInput,
        response: { 201: cashierSchema, ...authErrors, ...errors(400, 404, 409) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createCashier(request.body)),
  );

  app.patch(
    '/cashiers/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Изменить или отключить кассира',
        description:
          'Отключение закрывает доступ сразу. После смены пароля старый вход перестаёт работать, когда истечёт access token.',
        params: idParams,
        body: cashierPatch,
        response: { 200: cashierSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.updateCashier(request.params.id, request.body),
  );
};
