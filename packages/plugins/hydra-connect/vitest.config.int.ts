import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['backend/**/__test__/**/*.int.spec.ts'],
    exclude: ['dist/**', 'node_modules/**'],
    globals: false,
    // the specs share the plugin schema and commit rows
    fileParallelism: false,
  },
  plugins: [
    swc.vite({
      jsc: {
        parser: { syntax: 'typescript', tsx: false, decorators: true, dynamicImport: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
      module: { type: 'es6' },
    }),
  ],
});
