import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: 'react',
      // Unsplit, components load at import time, not as lazy chunks inside a test timeout (the build still splits).
      autoCodeSplitting: false,
    }),
    react(),
  ],
  test: {
    // the heavier jsdom specs run in about 120 ms locally and past five seconds on a busy ci runner
    testTimeout: 15_000,
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
  resolve: {
    alias: {
      // the built sdk is commonjs, and its require gives the route hooks a second router with no provider context
      '@hydrahost/plugin-sdk/router': resolve(__dirname, '../../packages/plugin-sdk/src/router.ts'),
      '@': resolve(__dirname, './src'),
      '~': resolve(__dirname, './src'),
      'virtual:brand': resolve(__dirname, './src/brand-default.ts'),
    },
  },
});
