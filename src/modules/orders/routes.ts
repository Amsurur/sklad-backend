import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf } from '../../lib/schemas.js';
import { orderDetailsSchema, orderSchema, ordersQuery } from './schema.js';
import * as service from './service.js';

const tags = ['Заказы'];
const security = [{ bearerAuth: [] }];

export const ordersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/orders',
    {
      schema: {
        tags,
        security,
        summary: 'Список заказов',
        querystring: ordersQuery,
        response: { 200: listOf(orderSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listOrders(request.query),
  );

  app.get(
    '/orders/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Заказ с остатками склада',
        params: idParams,
        response: { 200: orderDetailsSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.getOrder(request.params.id),
  );

  app.post(
    '/orders/:id/ship',
    {
      schema: {
        tags,
        security,
        summary: 'Списать и отгрузить',
        description: 'Только из статуса NEW.',
        params: idParams,
        response: {
          200: orderDetailsSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'INVALID_STATUS, INSUFFICIENT_STOCK']),
        },
      },
    },
    (request) => service.shipOrder(request.params.id),
  );

  app.post(
    '/orders/:id/complete',
    {
      schema: {
        tags,
        security,
        summary: 'Завершить',
        description: 'Только из статуса SHIPPED.',
        params: idParams,
        response: {
          200: orderDetailsSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'INVALID_STATUS']),
        },
      },
    },
    (request) => service.completeOrder(request.params.id),
  );

  app.post(
    '/orders/:id/cancel',
    {
      schema: {
        tags,
        security,
        summary: 'Отменить',
        description: 'Только из статуса NEW.',
        params: idParams,
        response: {
          200: orderDetailsSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'INVALID_STATUS']),
        },
      },
    },
    (request) => service.cancelOrder(request.params.id),
  );
};
