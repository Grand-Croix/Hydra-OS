// proves which imports the build guard rejects and which modules it treats as plugin frontend code.
import { ALLOWED_IMPORTS, REJECTED_IMPORTS } from '@repo/eslint-config/plugin-frontend-specimens';
import { describe, expect, it } from 'vitest';

import { hostAliasImportReason, pluginPackageLookup, serverOnlyImportReason } from '../plugin-import-guard.js';

const FILES: Record<string, string> = {
  '/repo/packages/plugins/acme/package.json': JSON.stringify({
    name: '@acme/plugin',
    hydraos: { id: 'acme', backend: '.', frontend: { kind: 'bundled', entry: './frontend-manifest' } },
  }),
  '/repo/packages/plugins/quiet/package.json': JSON.stringify({ name: '@acme/quiet', hydraos: { id: 'quiet', backend: '.' } }),
  '/repo/node_modules/.pnpm/react@19.2.0/node_modules/react/package.json': JSON.stringify({ name: 'react' }),
};

function read(path: string): string | undefined {
  return FILES[path];
}

describe('serverOnlyImportReason', () => {
  it('names a reason for a node built-in', () => {
    expect(serverOnlyImportReason('node:fs')).toBe('a Node built-in does not run in the browser');
  });

  it('points the root database import at the enums subpath', () => {
    expect(serverOnlyImportReason('@repo/database')).toContain('@repo/database/enums');
  });

  it('rejects every database subpath except the enums', () => {
    expect(serverOnlyImportReason('@repo/database/extensions/mac-address')).toContain('@repo/database/enums');
    expect(serverOnlyImportReason('@repo/database/pagination')).toContain('@repo/database/enums');
  });

  it('rejects the plugin sdk testing entry and allows the sdk root', () => {
    expect(serverOnlyImportReason('@hydrahost/plugin-sdk/testing')).toContain('specs');
    expect(serverOnlyImportReason('@hydrahost/plugin-sdk')).toBeUndefined();
  });

  it('allows the database enums, the workspace ui and third-party packages', () => {
    expect(['@repo/database/enums', '@repo/ui/components/card', 'react'].map(serverOnlyImportReason)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('hostAliasImportReason', () => {
  it('gives a reason for a host alias', () => {
    expect(hostAliasImportReason('@/lib/api')).toContain('host alias');
    expect(hostAliasImportReason('~/lib/api')).toContain('host alias');
  });

  it('gives no reason for a scoped package or a relative path', () => {
    expect(['@repo/ui/components/button', '@hydrahost/plugin-sdk', './local', '../up', 'react'].map(hostAliasImportReason)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('the shared import specimens', () => {
  const reasonFor = (source: string) => serverOnlyImportReason(source) ?? hostAliasImportReason(source);

  it('gives a reason for every rejected specimen and none for the allowed ones', () => {
    expect(REJECTED_IMPORTS.filter((source) => reasonFor(source) === undefined)).toEqual([]);
    expect(ALLOWED_IMPORTS.filter((source) => reasonFor(source) !== undefined)).toEqual([]);
  });
});

describe('pluginPackageLookup', () => {
  it('finds the plugin package that holds a frontend module', () => {
    expect(pluginPackageLookup(read)('/repo/packages/plugins/acme/dist/esm/frontend/widget.js')).toBe(
      '/repo/packages/plugins/acme',
    );
  });

  it('reads through rollup wrapper ids and query strings', () => {
    expect(pluginPackageLookup(read)('\0/repo/packages/plugins/acme/dist/esm/frontend/widget.js?commonjs-proxy')).toBe(
      '/repo/packages/plugins/acme',
    );
  });

  it('skips a plugin package whose key names no frontend', () => {
    expect(pluginPackageLookup(read)('/repo/packages/plugins/quiet/dist/cjs/plugin.js')).toBeUndefined();
  });

  it('skips third-party packages and paths with no package.json', () => {
    const lookup = pluginPackageLookup(read);

    expect(lookup('/repo/node_modules/.pnpm/react@19.2.0/node_modules/react/index.js')).toBeUndefined();
    expect(lookup('/elsewhere/module.js')).toBeUndefined();
  });

  it('reads each package.json once', () => {
    const reads: string[] = [];
    const lookup = pluginPackageLookup((path) => {
      reads.push(path);
      return read(path);
    });

    lookup('/repo/packages/plugins/acme/dist/esm/frontend/a.js');
    lookup('/repo/packages/plugins/acme/dist/esm/frontend/b.js');

    expect(reads.filter((path) => path === '/repo/packages/plugins/acme/package.json')).toHaveLength(1);
  });
});
