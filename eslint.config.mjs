import { config as baseConfig } from '@repo/eslint-config/base';
import { nestJsConfig } from '@repo/eslint-config/nest-js';
import { pluginFrontendImports } from '@repo/eslint-config/plugin-frontend';
import { reactConfig } from '@repo/eslint-config/react';

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scanZctrlFiles } = require('./apps/zctrl/tools/tiers.cjs');

// the core block sets rules only: without this parser eslint cannot read its .ts files
const typescriptLanguageOptions = baseConfig.find((config) => config.languageOptions?.parser)?.languageOptions;

const coreFiles = scanZctrlFiles({ skipUnclassified: true })
  .filter((file) => file.category === 'core')
  .map((file) => `apps/zctrl/src/${file.path}`);

export default [
  ...nestJsConfig.map((config) => ({
    ...config,
    files: ['apps/api/**/*.{ts,js}'],
  })),
  // the plugin frontend block keeps its own files: re-targeted onto apps/web it would ban node: in vite.config.ts.
  ...reactConfig
    .filter((config) => config !== pluginFrontendImports)
    .map((config) => ({
      ...config,
      files: [
        'apps/web/**/*.{ts,tsx,js,jsx}',
        'packages/ui/**/*.{ts,tsx,js,jsx}',
        'packages/plugin-sdk/**/*.{ts,tsx,js,jsx}',
      ],
    })),
  ...baseConfig.map((config) => ({
    ...config,
    files: ['packages/plugins/**/*.{ts,tsx,js,jsx}'],
  })),
  {
    files: ['apps/api/src/app.module.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: './admin/admin.module',
              message: 'Main app must not import AdminModule.',
            },
            {
              name: 'src/admin/admin.module',
              message: 'Main app must not import AdminModule.',
            },
            {
              name: '@hydrahost/plugin-sdk/testing',
              message: 'plugin-sdk testing helpers are spec-only.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/api/**/*.{ts,js}',
      'packages/plugins/**/*.{ts,tsx,js,jsx}',
      'packages/plugin-sdk/**/*.{ts,tsx,js,jsx}',
    ],
    ignores: ['**/*.{spec,test}.{ts,tsx,js}', '**/__test__/**', 'apps/api/src/app.module.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@hydrahost/plugin-sdk/testing',
              message: 'plugin-sdk testing helpers are spec-only.',
            },
          ],
        },
      ],
    },
  },
  pluginFrontendImports,
  {
    files: coreFiles.length ? coreFiles : ['apps/zctrl/src/constants.ts'],
    languageOptions: typescriptLanguageOptions,
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Core files must not access process.env directly. Inject configuration instead.',
        },
      ],
    },
  },
  {
    ignores: ['node_modules/**', '**/dist/**', '**/.turbo/**', '**/*.generated.ts', 'eslint.config.mjs'],
  },
];
