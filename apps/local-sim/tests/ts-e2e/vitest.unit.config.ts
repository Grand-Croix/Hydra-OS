import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: __dirname,
    include: ['**/*.unit.test.ts'],
    testTimeout: 10_000,
  },
  resolve: {
    alias: {
      '@repo/api-client/schemas/common': path.resolve(
        __dirname,
        '../../../../packages/api-client/src/schemas/common.ts',
      ),
    },
  },
});
