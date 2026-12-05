import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.js', 'apps/*/test/**/*.test.js'],
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    globalSetup: ['./test/global-setup.js'],
    setupFiles: ['./test/custom-emojis.js'],
    env: {
      NODE_ENV: 'test',
      MINTORA_NO_DOTENV: '1',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/mintora_test',
      GENESIS_SUPPLY: '10000000000',
      TIMEZONE: 'Europe/Istanbul',
    },
  },
});
