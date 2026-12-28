// Переменные окружения. Проверяются один раз при старте: с неверными
// значениями приложение не запустится.

import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL: z
      .string()
      .regex(/^\d+[smhd]$/, 'use 15m, 1h, 1d')
      .default('15m'),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    CORS_ORIGIN: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || !env.JWT_ACCESS_SECRET.startsWith('change-me'),
    { path: ['JWT_ACCESS_SECRET'], message: 'set a real secret in production' },
  );

export type Config = z.output<typeof envSchema>;

export function parseEnv(env: NodeJS.ProcessEnv): Config {
  const result = envSchema.safeParse(env);
  if (result.success) return result.data;
  // Только имена переменных и причина, без самих значений
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment:\n${problems.join('\n')}`);
}

export function loadDotEnv(): void {
  if (process.env.NODE_ENV === 'test') return;
  try {
    process.loadEnvFile();
  } catch {
    // Файла .env нет: на хостинге переменные заданы снаружи
  }
}

loadDotEnv();

export const config = parseEnv(process.env);
