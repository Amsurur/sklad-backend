// Тесты очищают базу, поэтому работают только с отдельной базой *_test.
const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5433/sklad_test?schema=public';
if (!new URL(url).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL: имя базы должно заканчиваться на _test');
}

export const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: url,
  JWT_ACCESS_SECRET: 'test-access-secret-at-least-32-chars-long',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://localhost:5173',
  TRUST_PROXY: '0',
};
