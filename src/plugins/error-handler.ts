// Все ошибки уходят клиенту в одном виде: { error: { code, message, details } }.

import fp from 'fastify-plugin';
import type { FastifyError } from 'fastify';
import { Prisma } from '@prisma/client';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError, toEnvelope } from '../lib/errors.js';

export default fp(async (app) => {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.statusCode)
        .send(toEnvelope(error.code, error.message, error.details));
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map(({ instancePath, message }) => ({
        path: instancePath.slice(1).replaceAll('/', '.'),
        message,
      }));
      return reply.status(400).send(toEnvelope('VALIDATION_ERROR', 'Проверьте поля', details));
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply.status(409).send(toEnvelope('CONFLICT', 'Такая запись уже есть'));
      }
      if (error.code === 'P2025') {
        return reply.status(404).send(toEnvelope('NOT_FOUND', 'Не найдено'));
      }
    }

    const status = error.statusCode ?? 500;
    if (status === 429) {
      return reply
        .status(429)
        .send(toEnvelope('RATE_LIMITED', 'Слишком много запросов, подождите минуту'));
    }
    if (status < 500) {
      // Например, сломанный JSON в теле запроса
      return reply.status(status).send(toEnvelope('VALIDATION_ERROR', 'Неверный запрос', []));
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply
      .status(500)
      .send(toEnvelope('INTERNAL_ERROR', 'Ошибка сервера', { requestId: request.id }));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send(toEnvelope('NOT_FOUND', 'Не найдено')),
  );
});
