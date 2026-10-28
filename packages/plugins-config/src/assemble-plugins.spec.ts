import { describe, expect, it } from 'vitest';

import { appendUnclaimedLocalPlugins } from './assemble-plugins';
import { loadOptionalPluginEntries } from './index';

function absent(specifier: string): never {
  const err = new Error(`Cannot find module '${specifier}'`);
  Object.assign(err, { code: 'MODULE_NOT_FOUND' });
  throw err;
}

function manifest(id: string): { id: string; version: string } {
  return { id, version: '1.0.0' };
}

describe('appendUnclaimedLocalPlugins', () => {
  it('skips a local package claimed while loading optional entries', () => {
    const claimed = new Set<string>(['@hydrahost/plugin-webvm-terminal']);
    const warnings: string[] = [];
    const optional = loadOptionalPluginEntries((specifier: string): unknown => {
      if (specifier === '@hydrahost/plugin-analytics') return { analyticsManifest: manifest('analytics') };
      return absent(specifier);
    }, claimed);

    expect(claimed.has('@hydrahost/plugin-analytics')).toBe(true);
    expect(claimed.has('@hydrahost/managed-edition')).toBe(true);
    expect(claimed.has('@hydrahost/plugin-operator-hub')).toBe(true);

    const loaded = appendUnclaimedLocalPlugins(optional, claimed, {
      filePath: 'hydraos.config.json',
      readText: () =>
        JSON.stringify({
          plugins: [{ package: '@hydrahost/plugin-analytics' }, { package: '@example/plugin-foo' }],
        }),
      requireFn: (specifier: string) => {
        if (specifier === '@example/plugin-foo') return manifest('foo');
        throw new Error(`unexpected require ${specifier}`);
      },
      logger: {
        warn(message: string) {
          warnings.push(message);
        },
      },
    });

    expect(loaded.map((entry) => entry.plugin.id)).toEqual([...optional.map((entry) => entry.plugin.id), 'foo']);
    expect(warnings.some((line) => line.includes('@hydrahost/plugin-analytics'))).toBe(true);
  });

  it('skips a local manifest whose id is already on a loaded built-in', () => {
    const claimed = new Set<string>();
    const warnings: string[] = [];
    const optional = loadOptionalPluginEntries((specifier: string): unknown => {
      if (specifier === '@hydrahost/plugin-analytics') return { analyticsManifest: manifest('analytics') };
      return absent(specifier);
    }, claimed);

    const loaded = appendUnclaimedLocalPlugins(optional, claimed, {
      filePath: 'hydraos.config.json',
      readText: () => JSON.stringify({ plugins: [{ package: '@example/plugin-shadow' }] }),
      requireFn: () => manifest('analytics'),
      logger: {
        warn(message: string) {
          warnings.push(message);
        },
      },
    });

    expect(loaded.map((entry) => entry.plugin.id)).toEqual(optional.map((entry) => entry.plugin.id));
    expect(warnings.some((line) => line.includes('"analytics"') && line.includes('explicit registry'))).toBe(true);
  });
});
