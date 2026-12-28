import { defineConfig } from 'vitest/config';
import { testEnv } from './tests/env.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: testEnv,
    globalSetup: ['tests/global-setup.ts'],
    // Все тесты работают с одной базой
    fileParallelism: false,
  },
});
