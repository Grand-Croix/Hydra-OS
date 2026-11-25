import { resolve } from 'node:path';

import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/__test__/**/*.spec.ts', '**/__test__/**/*.spec.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    globals: false,
  },
  resolve: {
    alias: {
      // the built sdk is commonjs, and its require gives the route hooks a second router with no provider context
      '@hydrahost/plugin-sdk/router': resolve(__dirname, '../../plugin-sdk/src/router.ts'),
    },
  },
  plugins: [
    swc.vite({
      include: /\.[jt]sx?$/,
      exclude: [],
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
