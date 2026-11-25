// plugin frontend code ships to the browser: a Node built-in or the Prisma client there fails at runtime, not in the build.
export const pluginFrontendImports = {
  files: ['**/frontend/**/*.{ts,tsx,js,jsx}', '**/plugin-frontend.ts'],
  ignores: ['**/*.{spec,test}.{ts,tsx,js}', '**/__test__/**'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        paths: [
          {
            name: '@hydrahost/plugin-sdk/testing',
            message: 'plugin-sdk testing helpers are spec-only.',
          },
          {
            name: '@repo/database',
            message: 'The Prisma client is server-only. Import @repo/database/enums for enums.',
          },
          {
            name: '@repo/active-record',
            message: '@repo/active-record is server-only. Call the backend of the plugin from browser code.',
          },
        ],
        patterns: [
          {
            group: ['node:*'],
            message: 'Plugin frontend code runs in the browser, where Node built-ins do not exist.',
          },
          {
            group: ['@repo/database/*', '!@repo/database/enums'],
            message: 'Only @repo/database/enums is safe in the browser. The other database subpaths are server-only.',
          },
          {
            group: ['@/*', '~/*'],
            message: 'Plugin code has no host alias. Import a package or use a relative path.',
          },
        ],
      },
    ],
  },
};
