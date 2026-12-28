import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors, idParams, listOf, pageQuery } from '../../lib/schemas.js';
import { receiptDetailsSchema, receiptInput, receiptSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Приходы'];
const security = [{ bearerAuth: [] }];

export const receiptsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/receipts',
    {
      schema: {
        tags,
        security,
        summary: 'Список приходов',
        querystring: pageQuery,
        response: { 200: listOf(receiptSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listReceipts(request.query),
  );

  app.post(
    '/receipts',
    {
      schema: {
        tags,
        security,
        summary: 'Зафиксировать приход',
        description:
          'Расходы делятся между товарами пропорционально сумме закупки. Изменить приход нельзя.',
        body: receiptInput,
        response: { 201: receiptDetailsSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    async (request, reply) => reply.status(201).send(await service.createReceipt(request.body)),
  );

  app.get(
    '/receipts/:id',
    {
      schema: {
        tags,
        security,
        summary: 'Приход с партиями',
        params: idParams,
        response: { 200: receiptDetailsSchema, ...authErrors, ...errors(400, 404) },
      },
    },
    (request) => service.getReceipt(request.params.id),
  );
};
