import { readHydraosPackageMeta } from '@hydrahost/plugin-sdk';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { rootWorkspaceYaml } from './root-init.js';
import { SHARED_PACKAGES } from './shared.js';

const fixture = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'operator-root');
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(fixture, path), 'utf8'));
const sdkPeer = z.object({ peerDependencies: z.object({ '@hydrahost/plugin-sdk': z.string() }) });
const hubSdkVersion = z
  .object({ version: z.string() })
  .parse(createRequire(import.meta.url)('@hydrahost/plugin-sdk/package.json')).version;

describe('the fixture operator root', () => {
  it('carries the overrides that pnpm plugins:root init writes', () => {
    expect(readFileSync(join(fixture, 'pnpm-workspace.yaml'), 'utf8')).toBe(
      rootWorkspaceYaml(undefined, SHARED_PACKAGES),
    );
  });

  it('declares a hydraos key for one CommonJS and one ESM plugin', () => {
    expect(readHydraosPackageMeta(readJson('plugin-root-cjs/package.json'), 'cjs')).toMatchObject({
      id: 'root-cjs',
      backend: './backend',
    });
    expect(readHydraosPackageMeta(readJson('plugin-root-esm/package.json'), 'esm')).toMatchObject({
      id: 'root-esm',
      backend: './backend',
      frontend: { kind: 'bundled', entry: './frontend' },
    });
  });

  it('accepts the hub SDK in both peer ranges', () => {
    for (const plugin of ['plugin-root-cjs', 'plugin-root-esm']) {
      const range = sdkPeer.parse(readJson(`${plugin}/package.json`)).peerDependencies['@hydrahost/plugin-sdk'];
      expect(semver.satisfies(hubSdkVersion, range), plugin).toBe(true);
    }
  });

  it('locks the two plugins and no shared package', () => {
    const lock = readFileSync(join(fixture, 'pnpm-lock.yaml'), 'utf8');
    expect(lock).toContain('@fixture/plugin-root-cjs');
    expect(lock).toContain('@fixture/plugin-root-esm');
    for (const name of SHARED_PACKAGES) {
      expect(lock, name).not.toContain(`\n  ${name}@`);
      expect(lock, name).not.toContain(`\n  '${name}@`);
    }
  });

  it('declares one plugin that is off until a layer turns it on', () => {
    const json = readJson('plugin-root-optin/package.json');
    expect(readHydraosPackageMeta(json, 'optin')).toMatchObject({
      id: 'root-optin',
      backend: './backend',
      enable: false,
    });
    expect(semver.satisfies(hubSdkVersion, sdkPeer.parse(json).peerDependencies['@hydrahost/plugin-sdk'])).toBe(true);
    expect(readFileSync(join(fixture, 'pnpm-lock.yaml'), 'utf8')).toContain('@fixture/plugin-root-optin');
  });
});
