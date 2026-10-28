import { config as baseConfig } from '@repo/eslint-config/base';

export default [
  ...baseConfig,
  {
    // Specs extracted verbatim from apps/bridge (nest-js preset tolerates `any` in test
    // doubles). Scoped to the offenders only; new specs must not use `any`.
    files: [
      'src/gateway/__test__/agent.servicer.spec.ts',
      'src/gateway/__test__/auth.interceptor.spec.ts',
      'src/gateway/__test__/interceptor-coverage.spec.ts',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    ignores: ['dist/**', 'eslint.config.mjs'],
  },
];
