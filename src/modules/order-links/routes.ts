import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf, pageQuery } from '../../lib/schemas.js';
import { orderLinkInput, orderLinkPatch, orderLinkSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Ссылки'];
const security = [{ bearerAuth: [] }];

export const orderLinksRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/order-links',
    {
      schema: {
        tags,
        security,
        summary: 'Список ссылок',
        querystring: pageQuery,
        response: { 200: listOf(orderLinkSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listLinks(request.query),
  );

  app.post(
    '/order-links',
    {
      schema: {
        tags,
        security,
        summary: 'Создать ссылку',
        body: orderLinkInput,
        response: { 201: orderLinkSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createLink(request.body)),
  );

  app.patch(
    '/order-links/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Включить или отключить ссылку',
        params: idParams,
        body: orderLinkPatch,
        response: { 200: orderLinkSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.setLinkActive(request.params.id, request.body.isActive),
  );
};
