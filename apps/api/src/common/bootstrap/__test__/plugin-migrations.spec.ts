import type { PluginManifest } from '@hydrahost/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const migrator = vi.hoisted(() => {
  const constructed: unknown[][] = [];
  const applied: string[][] = [];
  class FakePluginMigrator {
    constructor(...args: unknown[]) {
      constructed.push(args);
    }
    async applyAll(manifests: ReadonlyArray<{ id: string }>): Promise<void> {
      applied.push(manifests.map((manifest) => manifest.id));
    }
  }
  return { constructed, applied, FakePluginMigrator };
});

vi.mock('@hydrahost/plugin-runtime', () => ({ PluginMigrator: migrator.FakePluginMigrator }));

import { applyEnabledPluginMigrations } from '../plugin-migrations';

const entries: { enabled: boolean; plugin: PluginManifest }[] = [
  { enabled: true, plugin: { id: 'bid-ask', version: '1.0.0', schemaName: 'plugin_bid_ask' } },
  { enabled: true, plugin: { id: 'webvm-terminal', version: '1.0.0' } },
  { enabled: false, plugin: { id: 'netris', version: '1.0.0', schemaName: 'plugin_netris' } },
];

describe('applyEnabledPluginMigrations', () => {
  beforeEach(() => {
    migrator.constructed.length = 0;
    migrator.applied.length = 0;
  });

  it('hands only the enabled plugins to the migrator, with no CA', async () => {
    await applyEnabledPluginMigrations(entries, { DATABASE_URL: 'postgresql://hub@localhost/hydraos' });

    expect(migrator.constructed).toEqual([['postgresql://hub@localhost/hydraos']]);
    expect(migrator.applied).toEqual([['bid-ask', 'webvm-terminal']]);
  });

  it('throws before it builds a migrator when DATABASE_URL is unset or empty', async () => {
    await expect(applyEnabledPluginMigrations(entries, {})).rejects.toThrow('set DATABASE_URL');
    await expect(applyEnabledPluginMigrations(entries, { DATABASE_URL: '' })).rejects.toThrow('set DATABASE_URL');

    expect(migrator.constructed).toEqual([]);
  });
});
