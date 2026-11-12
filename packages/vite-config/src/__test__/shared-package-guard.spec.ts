import { describe, expect, it } from 'vitest';

import { duplicateSharedPackages } from '../shared-package-guard.js';

describe('duplicateSharedPackages', () => {
  it('reports a shared package bundled from two directories', () => {
    expect(
      duplicateSharedPackages(
        [
          '/app/node_modules/react/index.js',
          '/app/plugins/node_modules/.pnpm/react@19.3.1/node_modules/react/index.js',
          '/app/node_modules/react/cjs/react.production.js',
        ],
        ['react'],
      ),
    ).toEqual(
      new Map([['react', ['/app/node_modules/react', '/app/plugins/node_modules/.pnpm/react@19.3.1/node_modules/react']]]),
    );
  });

  it('reads scoped names and ignores query strings', () => {
    const copies = duplicateSharedPackages(
      [
        '/a/node_modules/@tanstack/react-router/dist/esm/index.js?v=1',
        '/b/node_modules/@tanstack/react-router/dist/esm/index.js',
      ],
      ['@tanstack/react-router'],
    );
    expect([...copies.keys()]).toEqual(['@tanstack/react-router']);
  });

  it('reports nothing for one copy, for packages outside the list or for files outside node_modules', () => {
    expect(
      duplicateSharedPackages(
        [
          '/app/node_modules/react/index.js',
          '\0/app/node_modules/react/index.js?commonjs-exports',
          '/a/node_modules/lodash/x.js',
          '/b/node_modules/lodash/x.js',
          '/app/packages/plugin-sdk/dist/index.js',
        ],
        ['react', '@hydrahost/plugin-sdk'],
      ),
    ).toEqual(new Map());
  });
});
