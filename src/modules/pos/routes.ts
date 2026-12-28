import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, listOf } from '../../lib/schemas.js';
import { posProductSchema, posSearchQuery, saleInput, saleSchema, salesQuery } from './schema.js';
import * as service from './service.js';

const tags = ['Касса'];
const security = [{ bearerAuth: [] }];

export const posRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/pos/products',
    {
      schema: {
        tags,
        security,
        summary: 'Товары своего магазина',
        querystring: posSearchQuery,
        response: { 200: listOf(posProductSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listShopProducts(request.user, request.query.search),
  );

  app.post(
    '/pos/sales',
    {
      schema: {
        tags,
        security,
        summary: 'Продать',
        description: 'Цену берёт сервер.',
        body: saleInput,
        response: {
          201: saleSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'INSUFFICIENT_STOCK']),
        },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createSale(request.user, request.body)),
  );

  app.get(
    '/pos/sales',
    {
      schema: {
        tags,
        security,
        summary: 'Свои продажи за день',
        querystring: salesQuery,
        response: { 200: listOf(saleSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listSales(request.user, request.query.date),
  );
};
