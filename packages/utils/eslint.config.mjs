import { builtinModules } from 'node:module';

import { config as baseConfig } from '@repo/eslint-config/base';

// The web apps bundle @repo/utils, so its source must stay free of Node and server-framework code.
const BROWSER_SAFE = '@repo/utils is bundled into the web apps; keep it browser-safe.';
const BARE_BUILTINS = builtinModules.filter((name) => !name.startsWith('node:'));
const FORBIDDEN_PREFIXES = [
  { regex: '^node:', label: 'Node built-in' },
  { regex: '^@nestjs/', label: 'NestJS' },
  { regex: '^zod(/|$)', label: 'zod' },
];
const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// esquery ends a regex literal at the first bare slash, so every slash is escaped.
const FORBIDDEN_SPECIFIER = [
  ...FORBIDDEN_PREFIXES.map(({ regex }) => regex),
  `^(${BARE_BUILTINS.map(escape).join('|')})$`,
]
  .join('|')
  .replaceAll('/', '\\/');

export default [
  ...baseConfig,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/__test__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: BARE_BUILTINS.map((name) => ({ name, message: `Node built-in. ${BROWSER_SAFE}` })),
          patterns: FORBIDDEN_PREFIXES.map(({ regex, label }) => ({ regex, message: `${label}. ${BROWSER_SAFE}` })),
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Buffer', message: `Node global. ${BROWSER_SAFE}` },
        { name: 'process', message: `Node global. ${BROWSER_SAFE}` },
      ],
      // no-restricted-imports does not see dynamic import().
      'no-restricted-syntax': [
        'error',
        {
          selector: `ImportExpression[source.value=/${FORBIDDEN_SPECIFIER}/]`,
          message: `Node built-in, NestJS or zod via dynamic import(). ${BROWSER_SAFE}`,
        },
      ],
    },
  },
  {
    ignores: ['dist/**', 'eslint.config.mjs'],
  },
];
