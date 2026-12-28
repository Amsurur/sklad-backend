import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf } from '../../lib/schemas.js';
import { shipmentDetailsSchema, shipmentSchema, shipmentsQuery, transferInput } from './schema.js';
import * as service from './service.js';

const tags = ['Накладные'];
const security = [{ bearerAuth: [] }];

export const shipmentsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/shipments',
    {
      schema: {
        tags,
        security,
        summary: 'Все накладные',
        querystring: shipmentsQuery,
        response: { 200: listOf(shipmentSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listShipments(request.query),
  );

  app.post(
    '/shipments/transfer',
    {
      schema: {
        tags,
        security,
        summary: 'Передать товар в магазин',
        body: transferInput,
        response: {
          201: shipmentDetailsSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'INSUFFICIENT_STOCK']),
        },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createTransfer(request.body)),
  );

  app.get(
    '/shipments/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Накладная',
        params: idParams,
        response: { 200: shipmentDetailsSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.getShipment(request.params.id),
  );
};
