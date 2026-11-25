import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/__test__/**/*.int.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    globals: false,
    fileParallelism: false,
  },
});
