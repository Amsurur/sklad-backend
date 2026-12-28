import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, dateSchema, errors, idSchema, listOf, pageQuery } from '../../lib/schemas.js';
import { batchSchema } from '../products/schema.js';
import * as service from './service.js';

const batchesQuery = pageQuery.extend({
  productId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export const batchesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/batches',
    {
      schema: {
        tags: ['Приходы'],
        security: [{ bearerAuth: [] }],
        summary: 'Все партии',
        querystring: batchesQuery,
        response: { 200: listOf(batchSchema), ...authErrors, ...errors(400) },
      },
    },
    (request) => service.listBatches(request.query),
  );
};
