import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    include: ['src/**/*.spec.ts'],
    // a checkout's own operator root must not reach the tests; a test that needs a root sets its own.
    env: { HYDRAOS_PLUGIN_ROOT: '/nonexistent/hydraos-operator-root' },
  },
});
