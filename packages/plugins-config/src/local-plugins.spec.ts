import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { loadLocalPluginEntries, type LoadLocalPluginEntriesOptions, type LocalPluginEntry } from './local-plugins';

function moduleError(code: string): Error {
  const err = new Error(`Cannot find module`);
  Object.assign(err, { code });
  return err;
}

function load(plugins: unknown, options: LoadLocalPluginEntriesOptions = {}): LocalPluginEntry[] {
  const { requireFn, ...rest } = options;
  return loadLocalPluginEntries({
    filePath: 'hydraos.config.json',
    readText: () => JSON.stringify({ plugins }),
    requireFn:
      requireFn ??
      (() => {
        throw new Error('require should not run');
      }),
    ...rest,
  });
}

describe('loadLocalPluginEntries', () => {
  it('returns no plugins when the file is missing', () => {
    expect(
      loadLocalPluginEntries({
        filePath: join(tmpdir(), 'definitely-missing-hydraos.config.json'),
        requireFn: () => {
          throw new Error('require should not run');
        },
      }),
    ).toEqual([]);
  });

  it('appends a valid manifest and defaults enabled and settings', () => {
    const entries = load([{ package: '@example/plugin-foo' }], {
      requireFn: () => ({ plugin: { id: 'foo', version: '1.0.0' } }),
    });
    expect(entries).toEqual([{ plugin: { id: 'foo', version: '1.0.0' }, enabled: true, settings: {} }]);
  });

  it('accepts a module whose export is the manifest', () => {
    const entries = load([{ package: '@example/plugin-foo' }], {
      requireFn: () => ({ id: 'foo', version: '1.0.0' }),
    });
    expect(entries.map((entry) => entry.plugin.id)).toEqual(['foo']);
  });

  it('prefers the conventional manifest export when several match', () => {
    const hydra = load([{ package: '@hydrahost/plugin-helpdesk-pylon' }], {
      requireFn: () => ({
        otherManifest: { id: 'other', version: '0.0.1' },
        helpdeskPylonManifest: { id: 'helpdesk-pylon', version: '1.0.0' },
      }),
    });
    expect(hydra.map((entry) => entry.plugin.id)).toEqual(['helpdesk-pylon']);

    const scoped = load([{ package: '@example/brokkr-plugin-foo' }], {
      requireFn: () => ({
        fooManifest: { id: 'wrong', version: '0.0.1' },
        brokkrPluginFooManifest: { id: 'foo', version: '2.0.0' },
      }),
    });
    expect(scoped.map((entry) => entry.plugin.id)).toEqual(['foo']);
  });

  it('uses the default export when several manifests have no conventional name', () => {
    const entries = load([{ package: '@example/plugin-foo' }], {
      requireFn: () => ({
        alpha: { id: 'alpha', version: '0.0.1' },
        default: { id: 'foo', version: '1.0.0' },
      }),
    });
    expect(entries.map((entry) => entry.plugin.id)).toEqual(['foo']);
  });

  it('treats one manifest object exported under two names as a single plugin', () => {
    const manifest = { id: 'foo', version: '1.0.0' };
    const entries = load([{ package: '@example/plugin-foo' }], {
      requireFn: () => ({ default: manifest, fooManifest: manifest }),
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.plugin).toBe(manifest);
  });

  it('rejects a package with no manifest export', () => {
    expect(() => load([{ package: '@example/plugin-foo' }], { requireFn: () => ({ version: 1 }) })).toThrow(
      /no manifest export/,
    );
  });

  it('rejects ambiguous manifest exports', () => {
    expect(() =>
      load([{ package: '@example/plugin-foo' }], {
        requireFn: () => ({
          alpha: { id: 'alpha', version: '0.0.1' },
          beta: { id: 'beta', version: '0.0.2' },
        }),
      }),
    ).toThrow(/alpha, beta/);
  });

  it.each(['./plugin', '../plugin', '/tmp/plugin', 'node:fs', 'file:./plugin', 'C:\\plugin'])(
    'rejects filesystem package specifier %s',
    (packageName) => {
      expect(() => load([{ package: packageName }])).toThrow(/Node package name/);
    },
  );

  it.each(['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'])('rejects a package that is not installed (%s)', (code) => {
    expect(() =>
      load([{ package: '@example/plugin-missing' }], {
        requireFn: () => {
          throw moduleError(code);
        },
      }),
    ).toThrow('Plugin "@example/plugin-missing" is not installed');
  });

  it('rejects require failures other than a missing package', () => {
    expect(() =>
      load([{ package: '@example/plugin-foo' }], {
        requireFn: () => {
          throw new Error('syntax error in plugin');
        },
      }),
    ).toThrow(/syntax error in plugin/);
  });

  it('rejects settings that do not match the plugin schema', () => {
    expect(() =>
      load([{ package: '@example/plugin-foo', settings: {} }], {
        requireFn: () => ({
          default: { id: 'foo', version: '1.0.0', configSchema: z.object({ token: z.string() }) },
        }),
      }),
    ).toThrow(/Plugin "foo" config validation failed:[\s\S]*token/);
  });

  it('keeps the explicit registry entry when a local manifest reuses its id', () => {
    const warnings: string[] = [];
    const entries = load([{ package: '@example/plugin-foo', settings: { token: 'nope' } }], {
      claimedIds: new Set(['foo']),
      requireFn: () => ({
        default: { id: 'foo', version: '9.0.0', configSchema: z.object({ token: z.string() }) },
      }),
      logger: {
        warn(message) {
          warnings.push(message);
        },
      },
    });
    expect(entries).toEqual([]);
    expect(warnings.some((line) => line.includes('foo') && line.includes('explicit registry'))).toBe(true);
  });

  it('skips a package the explicit registry already claims', () => {
    let required = false;
    const warnings: string[] = [];
    const entries = load([{ package: '@hydrahost/plugin-webvm-terminal', enabled: false, settings: { token: 'x' } }], {
      claimedPackages: new Set(['@hydrahost/plugin-webvm-terminal']),
      requireFn: () => {
        required = true;
        return { default: { id: 'webvm-terminal', version: '0.0.1' } };
      },
      logger: {
        warn(message) {
          warnings.push(message);
        },
      },
    });
    expect(required).toBe(false);
    expect(entries).toEqual([]);
    expect(warnings.some((line) => line.includes('@hydrahost/plugin-webvm-terminal'))).toBe(true);
  });

  it('appends a disabled entry without parsing settings', () => {
    const entries = load([{ package: '@example/plugin-foo', enabled: false, settings: {} }], {
      requireFn: () => ({
        default: {
          id: 'foo',
          version: '1.0.0',
          configSchema: z.object({ token: z.string() }),
        },
      }),
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.enabled).toBe(false);
    expect(entries[0]?.plugin.id).toBe('foo');
    expect(entries[0]?.settings).toEqual({});
  });

  it('rejects a duplicate plugin id', () => {
    expect(() =>
      load([{ package: '@example/plugin-a' }, { package: '@example/plugin-b' }], {
        requireFn: (specifier) => ({ default: { id: 'same', version: specifier } }),
      }),
    ).toThrow(/plugin id "same" is listed twice/);
  });

  it('rejects a duplicate package name', () => {
    expect(() =>
      load([{ package: '@example/plugin-foo' }, { package: '@example/plugin-foo' }], {
        requireFn: () => {
          throw new Error('require should not run');
        },
      }),
    ).toThrow(/package "@example\/plugin-foo" is listed twice/);
  });

  it('reads the file named by BROKKR_PLUGINS_FILE', () => {
    const directory = mkdtempSync(join(tmpdir(), 'brokkr-plugins-'));
    const filePath = join(directory, 'custom.json');
    writeFileSync(filePath, JSON.stringify({ plugins: [{ package: '@example/plugin-foo' }] }));
    const entries = loadLocalPluginEntries({
      env: { BROKKR_PLUGINS_FILE: filePath },
      requireFn: () => ({ default: { id: 'foo', version: '1.0.0' } }),
    });
    expect(entries).toEqual([{ plugin: { id: 'foo', version: '1.0.0' }, enabled: true, settings: {} }]);
  });
});
