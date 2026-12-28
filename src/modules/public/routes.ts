import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errors } from '../../lib/schemas.js';
import { publicLinkSchema, publicOrderInput, publicOrderSchema, tokenParams } from './schema.js';
import * as service from './service.js';

const tags = ['Публичные'];

export const publicRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/public/order-links/:token',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Товары и цены по ссылке',
        params: tokenParams,
        response: { 200: publicLinkSchema, ...errors(404, 410, 429) },
      },
    },
    (request) => service.getPublicLink(request.params.token),
  );

  app.post(
    '/public/order-links/:token/orders',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Отправить заказ',
        params: tokenParams,
        body: publicOrderInput,
        response: { 201: publicOrderSchema, ...errors(400, 404, 410, 429) },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createPublicOrder(request.params.token, request.body)),
  );
};
