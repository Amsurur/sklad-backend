import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { config } from './config/index.js';
import { prisma } from './lib/prisma.js';
import authPlugin from './plugins/auth.js';
import errorHandler from './plugins/error-handler.js';
import swagger from './plugins/swagger.js';
import { apiRoutes } from './modules/routes.js';

/** Token ссылки оптовика открывает цены, поэтому в logs он не попадает */
export const hideLinkToken = (url: string) =>
  url.replace(/(\/public\/order-links\/)[^/?]+/, '$1***');

export async function buildApp(
  options: { logger?: FastifyServerOptions['logger']; rateLimit?: boolean } = {},
) {
  const app = Fastify({
    logger: options.logger ?? {
      level: config.LOG_LEVEL,
      serializers: {
        req: (request) => ({
          method: request.method,
          url: hideLinkToken(request.url),
          ip: request.ip,
        }),
      },
    },
    // Доверяем X-Forwarded-For только от известного числа proxy, иначе клиент
    // сможет подделать IP и обойти rate limit.
    trustProxy: (_address, hop) => hop < config.TRUST_PROXY,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(errorHandler);
  await app.register(cors, {
    origin: config.CORS_ORIGIN,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  // CSP выключен, потому что Swagger UI использует inline scripts
  await app.register(helmet, { contentSecurityPolicy: false });
  if (options.rateLimit ?? true) {
    await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  }
  await app.register(swagger);
  await app.register(authPlugin);

  app.addHook('onClose', () => prisma.$disconnect());

  app.get('/health', { schema: { hide: true } }, async (request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch (err) {
      request.log.error({ err }, 'database unreachable');
      return reply.status(503).send({ status: 'error' });
    }
  });

  await app.register(apiRoutes, { prefix: '/api/v1' });
  return app;
}
