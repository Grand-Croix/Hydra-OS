import { config as baseConfig } from '@repo/eslint-config/base';

export default [
  ...baseConfig,
  {
    ignores: ['dist/**', 'src/gen/**', 'eslint.config.mjs'],
  },
];
