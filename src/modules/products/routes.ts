import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authErrors, errors, idParams, listOf, pageQuery, searchQuery } from '../../lib/schemas.js';
import {
  movementSchema,
  productDetailsSchema,
  productInput,
  productPatch,
  productSchema,
} from './schema.js';
import * as service from './service.js';

const tags = ['Товары'];
const security = [{ bearerAuth: [] }];

export const productsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/products',
    {
      schema: {
        tags,
        security,
        summary: 'Список товаров',
        querystring: searchQuery,
        response: { 200: listOf(productSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listProducts(request.query),
  );

  app.post(
    '/products',
    {
      schema: {
        tags,
        security,
        summary: 'Создать товар',
        body: productInput,
        response: { 201: productSchema, ...authErrors, ...errors(400) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createProduct(request.body)),
  );

  app.get(
    '/products/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Карточка товара',
        params: idParams,
        response: { 200: productDetailsSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.getProduct(request.params.id),
  );

  app.patch(
    '/products/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Изменить товар',
        params: idParams,
        body: productPatch,
        response: { 200: productSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.updateProduct(request.params.id, request.body),
  );

  app.delete(
    '/products/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Удалить товар',
        description:
          'Без истории запись удаляется совсем, с историей скрывается из списков. 409 IN_USE: причина в message.',
        params: idParams,
        response: {
          204: z.null().describe('Удалено'),
          ...authErrors,
          ...errors(400, 404, [409, 'IN_USE']),
        },
      },
    },
    async (request, reply) => {
      await service.deleteProduct(request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/products/:id/movements',
    {
      schema: {
        tags,
        security,
        summary: 'История движения',
        params: idParams,
        querystring: pageQuery,
        response: { 200: listOf(movementSchema), ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.listMovements(request.params.id, request.query),
  );
};
