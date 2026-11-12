import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: __dirname,
    include: ['**/*.unit.test.ts'],
    testTimeout: 10_000,
  },
});
