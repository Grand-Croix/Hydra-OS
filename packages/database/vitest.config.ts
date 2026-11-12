import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
    // The shipped-SQL tests run DDL (ALTER TABLE, DROP INDEX) inside a rolled-back transaction, which holds an
    // ACCESS EXCLUSIVE lock on shared tables; beside files that insert or delete organizations that deadlocks (40P01).
    fileParallelism: false,
  },
});
