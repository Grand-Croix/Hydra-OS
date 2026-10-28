import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/__test__/**/*.spec.ts', '**/__test__/**/*.spec.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    globals: false,
  },
  plugins: [
    swc.vite({
      jsc: {
        parser: { syntax: 'typescript', tsx: true, decorators: true, dynamicImport: true },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
          react: { runtime: 'automatic' },
        },
      },
      module: { type: 'es6' },
    }),
  ],
});
