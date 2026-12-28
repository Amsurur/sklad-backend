import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authErrors, errors, idParams, listOf, pageQuery, searchQuery } from '../../lib/schemas.js';
import { shipmentSchema } from '../shipments/schema.js';
import {
  paymentInput,
  paymentSchema,
  wholesalerInput,
  wholesalerPatch,
  wholesalerSchema,
} from './schema.js';
import * as service from './service.js';

const tags = ['Оптовики'];
const security = [{ bearerAuth: [] }];

export const wholesalersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/wholesalers',
    {
      schema: {
        tags,
        security,
        summary: 'Оптовики с долгами',
        querystring: searchQuery,
        response: { 200: listOf(wholesalerSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listWholesalers(request.query),
  );

  app.post(
    '/wholesalers',
    {
      schema: {
        tags,
        security,
        summary: 'Создать оптовика',
        body: wholesalerInput,
        response: { 201: wholesalerSchema, ...authErrors, ...errors(400, 409) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createWholesaler(request.body)),
  );

  app.get(
    '/wholesalers/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Карточка оптовика',
        params: idParams,
        response: { 200: wholesalerSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.getWholesaler(request.params.id),
  );

  app.patch(
    '/wholesalers/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Изменить контакты',
        params: idParams,
        body: wholesalerPatch,
        response: { 200: wholesalerSchema, ...authErrors, ...errors(400, 404, 409) },
      },
    },
    (request) => service.updateWholesaler(request.params.id, request.body),
  );

  app.delete(
    '/wholesalers/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Удалить оптовика',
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
      await service.deleteWholesaler(request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/wholesalers/:id/shipments',
    {
      schema: {
        tags,
        security,
        summary: 'Накладные оптовика',
        params: idParams,
        querystring: pageQuery,
        response: { 200: listOf(shipmentSchema), ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.listWholesalerShipments(request.params.id, request.query),
  );

  app.get(
    '/wholesalers/:id/payments',
    {
      schema: {
        tags,
        security,
        summary: 'Оплаты оптовика',
        params: idParams,
        querystring: pageQuery,
        response: { 200: listOf(paymentSchema), ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.listPayments(request.params.id, request.query),
  );

  app.post(
    '/wholesalers/:id/payments',
    {
      schema: {
        tags,
        security,
        summary: 'Внести оплату',
        params: idParams,
        body: paymentInput,
        response: {
          201: paymentSchema,
          ...authErrors,
          ...errors(400, 404, [409, 'PAYMENT_EXCEEDS_DEBT']),
        },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await service.createPayment(request.params.id, request.body)),
  );
};
