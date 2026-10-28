import { describe, expect, it } from 'vitest';

import {
  manifestsToMigrate,
  readPluginList,
  resolvePluginsFileOverride,
} from '../apply-plugin-migrations.helpers';

describe('manifestsToMigrate', () => {
  it('keeps every defined plugin that owns a schema, including one that is disabled', () => {
    const migrated = manifestsToMigrate([
      { enabled: true, plugin: { id: 'bid-ask', schemaName: 'plugin_bid_ask' } },
      { enabled: true, plugin: { id: 'webvm-terminal' } },
      { enabled: false, plugin: { id: 'netris', schemaName: 'plugin_netris' } },
    ]);
    expect(migrated.map((plugin) => plugin.id)).toEqual(['bid-ask', 'netris']);
  });
});

describe('readPluginList', () => {
  const list = [{ plugin: { id: 'bid-ask', version: '1.0.0' } }];

  it('accepts a root array and a default export', () => {
    expect(readPluginList(list)).toEqual(list);
    expect(readPluginList({ default: list })).toEqual(list);
  });

  it('rejects a manifest missing id or version, and a value that is not a list', () => {
    expect(() => readPluginList([{ plugin: { version: '1.0.0' } }])).toThrow(
      'plugins-config did not export a plugin list',
    );
    expect(() => readPluginList([{ plugin: { id: 'bid-ask' } }])).toThrow(
      'plugins-config did not export a plugin list',
    );
    expect(() => readPluginList({ plugins: list })).toThrow('plugins-config did not export a plugin list');
    expect(() => readPluginList(null)).toThrow('plugins-config did not export a plugin list');
  });
});

describe('resolvePluginsFileOverride', () => {
  it('leaves an explicit path and a file in the working directory alone', () => {
    expect(
      resolvePluginsFileOverride({
        configuredPath: '/tmp/hydraos.config.json',
        cwdHasFile: false,
        rootHasFile: true,
        rootFile: '/repo/hydraos.config.json',
      }),
    ).toBeUndefined();
    expect(
      resolvePluginsFileOverride({
        configuredPath: '',
        cwdHasFile: true,
        rootHasFile: true,
        rootFile: '/repo/hydraos.config.json',
      }),
    ).toBeUndefined();
  });

  it('points at the repo root file when the working directory has none', () => {
    expect(
      resolvePluginsFileOverride({
        configuredPath: '  ',
        cwdHasFile: false,
        rootHasFile: true,
        rootFile: '/repo/hydraos.config.json',
      }),
    ).toBe('/repo/hydraos.config.json');
  });
});
