import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';
import '../modules/schemas.js';

export default fp(async (app) => {
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Склад и продажи API',
        version: '0.1.0',
        description:
          'Все деньги в долларах, даты в ISO 8601 UTC. «Сегодня» и «месяц» считаются по времени Душанбе.',
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject: (document) => {
      const result = jsonSchemaTransformObject(document);
      // Библиотека добавляет к каждому ответу копию с суффиксом Input. Они не
      // используются и только путают с телами запросов.
      const schemas = ('components' in result && result.components?.schemas) || {};
      for (const name of Object.keys(schemas)) if (name.endsWith('Input')) delete schemas[name];
      return result;
    },
  });
  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list', persistAuthorization: true },
  });
});
