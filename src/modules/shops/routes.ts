import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf } from '../../lib/schemas.js';
import { shopInput, shopPatch, shopSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Магазины'];
const security = [{ bearerAuth: [] }];

export const shopsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/shops',
    {
      schema: {
        tags,
        security,
        summary: 'Все магазины',
        response: { 200: listOf(shopSchema), ...authErrors },
      },
    },
    () => service.listShops(),
  );

  app.post(
    '/shops',
    {
      schema: {
        tags,
        security,
        summary: 'Создать магазин',
        body: shopInput,
        response: { 201: shopSchema, ...authErrors, ...errors(400) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createShop(request.body)),
  );

  app.patch(
    '/shops/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Изменить магазин',
        params: idParams,
        body: shopPatch,
        response: { 200: shopSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.updateShop(request.params.id, request.body),
  );
};
