import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authErrors, errors } from '../../lib/schemas.js';
import { dashboardQuery, dashboardSchema } from './schema.js';
import * as service from './service.js';

const tags = ['Отчёты'];
const security = [{ bearerAuth: [] }];

export const reportsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/reports/dashboard',
    {
      schema: {
        tags,
        security,
        summary: 'Сводка за месяц',
        querystring: dashboardQuery,
        response: { 200: dashboardSchema, ...authErrors, ...errors(400) },
      },
    },
    (request) => service.getDashboard(request.query.month),
  );
};
