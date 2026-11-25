import { nestJsConfig } from '@repo/eslint-config/nest-js';

export default [
  ...nestJsConfig,
  {
    ignores: ['dist/**', 'backend/dist/**', 'eslint.config.mjs'],
  },
];
