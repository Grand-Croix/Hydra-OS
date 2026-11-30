import { definePlugin, hydraosPackageMetaSchema } from '@hydrahost/plugin-sdk';
import Ajv from 'ajv';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  dependencyNames,
  type DiscoveredPackage,
  discoverPackages,
  type PackageKey,
  readPackageKeys,
} from './discover.js';
import {
  configTypePackages,
  configTypesFile,
  frontendBarrel,
  frontendPackages,
  hydraosConfigJsonSchema,
  pluginSourcesCss,
  rootFrontendShim,
  rootShimSpecifier,
} from './generate.js';
import { hydraosConfigSchema, hydraosPluginEntrySchema } from './hydraos-config.js';

const require = createRequire(import.meta.url);

const NOMAD = '@hydrahost/plugin-nomad';

const packageExports = z.object({ exports: z.record(z.unknown()).default({}) });

const quietLogger = { warn: () => undefined };

function candidateKeys() {
  return readPackageKeys({
    requireFn: require,
    dependencyNames: dependencyNames(require('../package.json')),
    listedPackages: [],
    logger: quietLogger,
  });
}

function nomadPackages(): DiscoveredPackage[] {
  return discoverPackages({ requireFn: require, dependencyNames: [NOMAD], listedPackages: [], logger: quietLogger });
}

function emittedSchema(packages: readonly DiscoveredPackage[]) {
  return hydraosConfigJsonSchema({ file: hydraosConfigSchema, entry: hydraosPluginEntrySchema, packages });
}

function validatorFor(packages: readonly DiscoveredPackage[]) {
  return new Ajv({ allErrors: true, validateFormats: false }).compile(emittedSchema(packages));
}

function nomadEntry(settings: Record<string, unknown>) {
  return { plugins: [{ package: NOMAD, settings }] };
}

function frontendKey(id: string, rank?: number): PackageKey {
  return {
    name: `@example/hydraos-plugin-${id}`,
    meta: hydraosPackageMetaSchema.parse({ id, frontend: { kind: 'bundled', entry: './frontend-manifest' }, rank }),
    packageJson: '',
    installedIn: 'plugins-config',
    usesRecords: false,
  };
}

describe('frontendPackages', () => {
  it('orders unranked frontends after the ranked ones, by id', () => {
    const keys = [frontendKey('zeta'), frontendKey('beta', 20), frontendKey('alpha'), frontendKey('gamma', 10)];

    expect(frontendPackages(keys).map((key) => key.meta.id)).toEqual(['gamma', 'beta', 'alpha', 'zeta']);
  });
});

describe('configTypesFile', () => {
  it('lists exactly the candidates that export ./config in the types file', () => {
    const keys = candidateKeys();
    const expected = keys
      .map((key) => key.name)
      .filter((name) => './config' in packageExports.parse(require(`${name}/package.json`)).exports);
    const imported = [...configTypesFile(keys).matchAll(/^import type \{\} from '(.+)\/config';$/gm)].map(
      (match) => match[1],
    );

    expect(expected.length).toBeGreaterThan(0);
    expect(imported).toEqual(expected);
  });
});

describe('hydraosConfigJsonSchema', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fails a JSON config with a wrong-typed setting against the emitted schema', () => {
    const validate = validatorFor(nomadPackages());

    expect(validate(nomadEntry({ timeoutMs: 5000 }))).toBe(true);
    expect(validate(nomadEntry({ timeoutMs: 'slow' }))).toBe(false);
  });

  it('fails a JSON config with an extra setting for a typed plugin', () => {
    expect(validatorFor(nomadPackages())(nomadEntry({ jobPriority: 50 }))).toBe(false);
  });

  it('checks bind and prefer keys against the contract grammar in the emitted schema', () => {
    const validate = validatorFor(nomadPackages());

    expect(validate({ bind: { 'hydraos/geocoder/v1': 'radar-geocoding' } })).toBe(true);
    expect(validate({ bind: { geocoder: 'radar-geocoding' } })).toBe(false);
    expect(validate({ bind: { 'hydraos/east-west-fabric/v1': { INFINIBAND: 'ufm' } } })).toBe(true);
    expect(validate({ bind: { 'hydraos/east-west-fabric/v1': { infiniband: 'ufm' } } })).toBe(false);
    expect(validate({ prefer: { 'hydraos/lead-capture/v1': ['hubspot-leads'] } })).toBe(true);
    expect(validate({ prefer: [['@hydrahost/plugin-a', '@hydrahost/plugin-b']] })).toBe(false);
  });

  it('emits grants as a map of item lists in the schema', () => {
    const validate = validatorFor(nomadPackages());

    expect(validate({ grants: { nomad: ['gate:x', 'db:full'] } })).toBe(true);
    expect(validate({ grants: { nomad: 'gate:x' } })).toBe(false);
    expect(validate({ grants: ['gate:x'] })).toBe(false);
  });

  it('checks grant items against the capability grammar in the emitted schema', () => {
    const validate = validatorFor(nomadPackages());
    const grants = z.object({
      properties: z.object({
        grants: z.object({ additionalProperties: z.object({ items: z.object({ pattern: z.string() }) }) }),
      }),
    });

    expect(grants.parse(emittedSchema(nomadPackages())).properties.grants.additionalProperties.items.pattern).toBe(
      '^(gate|csp|db|route|csp-staff):[^\\s;,]+$',
    );
    expect(validate({ grants: { nomad: ['redis'] } })).toBe(false);
    expect(validate({ grants: { nomad: ['env:FOO'] } })).toBe(false);
    expect(validate({ grants: { nomad: ['csp:https://cdn.example'] } })).toBe(true);
  });

  it('accepts any settings for a package it does not type', () => {
    const validate = validatorFor(nomadPackages());
    const config = {
      $schema: '/app/packages/plugins-config/dist/hydraos.config.schema.json',
      plugins: [{ package: '@example/hydraos-plugin-foo', enabled: true, settings: { region: ['eu'] } }],
    };

    expect(validate(config)).toBe(true);
  });

  it('rejects a key that the loader rejects', () => {
    const validate = validatorFor(nomadPackages());

    expect(validate({ plugin: [] })).toBe(false);
    expect(validate({ plugins: [{ package: NOMAD, settigns: {} }] })).toBe(false);
  });

  it('writes no default and no value from the environment', () => {
    vi.stubEnv('NOMAD_ADDR', 'http://leaked.example:4646');
    vi.stubEnv('NOMAD_TOKEN', 'leaked-token');

    const text = JSON.stringify(emittedSchema(nomadPackages()));

    expect(text).not.toContain('"default"');
    expect(text).not.toContain('leaked');
  });

  it('leaves a field with a default optional whatever the environment holds', () => {
    vi.stubEnv('NOMAD_ADDR', '');

    expect(validatorFor(nomadPackages())(nomadEntry({ token: 'secret' }))).toBe(true);
  });

  it('accepts an explicit empty string for a piped optional field', () => {
    expect(validatorFor(nomadPackages())(nomadEntry({ region: '' }))).toBe(true);
  });

  it('emits the schema without calling a default', () => {
    const fallback = vi.fn((): string => {
      throw new Error('a default ran');
    });
    const probe: DiscoveredPackage = {
      name: '@example/hydraos-plugin-probe',
      meta: hydraosPackageMetaSchema.parse({ id: 'probe', backend: '.' }),
      version: '0.0.0',
      installedIn: 'plugins-config',
      usesRecords: false,
      manifest: definePlugin({
        id: 'probe',
        version: '0.0.0',
        configSchema: z.object({ value: z.string().default(fallback) }),
      }),
    };

    expect(() => emittedSchema([probe])).not.toThrow();
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe('the operator-root frontends', () => {
  const SHIM = '../../../plugins/.hydraos/frontends.generated.mjs';
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tmp(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'generate-root-')));
    tmpDirs.push(dir);
    return dir;
  }

  function packageKey(
    name: string,
    installedIn: PackageKey['installedIn'],
    options: { frontend?: boolean; rank?: number; packageJson?: string } = {},
  ): PackageKey {
    const id = (name.split('/').pop() ?? name).replace(/^plugin-/, '');
    return {
      name,
      installedIn,
      usesRecords: false,
      packageJson: options.packageJson ?? `/nonexistent/${id}/package.json`,
      meta: hydraosPackageMetaSchema.parse({
        id,
        ...(options.frontend === false ? {} : { frontend: { kind: 'bundled', entry: './frontend' } }),
        ...(options.rank === undefined ? {} : { rank: options.rank }),
      }),
    };
  }

  it('imports root frontends from the shim and checks each one, in rank order', () => {
    const barrel = frontendBarrel(
      [
        packageKey('@hydrahost/plugin-alpha', 'plugins-config', { rank: 2 }),
        packageKey('@acme/plugin-beta', 'operator-root', { rank: 1 }),
      ],
      SHIM,
    );
    expect(barrel).toContain("import { alphaFrontendManifest } from '@hydrahost/plugin-alpha/frontend';");
    expect(barrel).toContain(`import { betaFrontendManifest } from '${SHIM}';`);
    expect(barrel).toContain(
      'export const frontendManifests: PluginFrontendManifest[] = [rootFrontendManifest(betaFrontendManifest, "@acme/plugin-beta"), alphaFrontendManifest];',
    );
  });

  it('refuses root frontends without a shim path', () => {
    expect(() => frontendBarrel([packageKey('@acme/plugin-beta', 'operator-root')])).toThrow(
      'operator-root frontends need the path of the operator-root shim',
    );
  });

  it('exports each root frontend from its package in the shim, with a distinct name for a clash', () => {
    const shim = rootFrontendShim([
      packageKey('@acme/plugin-gamma', 'operator-root'),
      packageKey('@other/plugin-gamma', 'operator-root'),
      packageKey('@hydrahost/plugin-alpha', 'plugins-config'),
    ]);
    expect(shim.module.split('\n').slice(1)).toEqual([
      "export { gammaFrontendManifest } from '@acme/plugin-gamma/frontend';",
      "export { gammaFrontendManifest as gammaFrontendManifest2 } from '@other/plugin-gamma/frontend';",
      '',
    ]);
    expect(shim.declarations.split('\n').slice(1)).toEqual([
      'export declare const gammaFrontendManifest: unknown;',
      'export declare const gammaFrontendManifest2: unknown;',
      '',
    ]);
  });

  it('leaves operator-root packages out of the config types', () => {
    const packageJson = join(tmp(), 'package.json');
    writeFileSync(packageJson, JSON.stringify({ exports: { './config': './config.d.ts' } }));
    expect(
      configTypePackages([
        packageKey('@hydrahost/plugin-alpha', 'plugins-config', { packageJson }),
        packageKey('@acme/plugin-beta', 'operator-root', { packageJson }),
      ]),
    ).toEqual(['@hydrahost/plugin-alpha']);
  });

  it('lists each frontend package directory as a Tailwind source, workspace and root alike', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'root/node_modules/@acme/plugin-beta'), { recursive: true });
    writeFileSync(join(dir, 'root/node_modules/@acme/plugin-beta/package.json'), '{}');
    mkdirSync(join(dir, 'plugins/alpha'), { recursive: true });
    writeFileSync(join(dir, 'plugins/alpha/package.json'), '{}');
    mkdirSync(join(dir, 'pkg/src'), { recursive: true });
    const css = pluginSourcesCss(
      [
        packageKey('@acme/plugin-beta', 'operator-root', {
          packageJson: join(dir, 'root/node_modules/@acme/plugin-beta/package.json'),
        }),
        packageKey('@hydrahost/plugin-alpha', 'plugins-config', {
          packageJson: join(dir, 'plugins/alpha/package.json'),
        }),
        packageKey('@hydrahost/plugin-gamma', 'plugins-config', { frontend: false }),
      ],
      join(dir, 'pkg/src'),
    );
    expect(css.split('\n').slice(1)).toEqual([
      '@source "../../plugins/alpha";',
      '@source "../../root/node_modules/@acme/plugin-beta";',
      '',
    ]);
  });

  it('writes no Tailwind source without frontends', () => {
    expect(
      pluginSourcesCss([packageKey('@hydrahost/plugin-alpha', 'plugins-config', { frontend: false })], '/x')
        .split('\n')
        .slice(1),
    ).toEqual(['']);
  });

  it('gives the shim a path relative to src', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'pkg/src'), { recursive: true });
    mkdirSync(join(dir, 'root/.hydraos'), { recursive: true });
    writeFileSync(join(dir, 'root/.hydraos/frontends.generated.mjs'), '');
    expect(rootShimSpecifier(join(dir, 'pkg'), join(dir, 'root/.hydraos/frontends.generated.mjs'))).toBe(
      '../../root/.hydraos/frontends.generated.mjs',
    );
  });

  it('refuses a shim the barrel cannot reach', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'pkg/src'), { recursive: true });
    expect(() => rootShimSpecifier(join(dir, 'pkg'), join(dir, 'root/.hydraos/frontends.generated.mjs'))).toThrow(
      'cannot reach the operator-root shim',
    );
  });
});

describe('the frontend slot keys', () => {
  it('carries the slots each frontend defines into the barrel, keyed by plugin id', () => {
    const key = (id: string, slots?: { defines: string[] }): PackageKey => ({
      name: `@example/plugin-${id}`,
      installedIn: 'plugins-config',
      usesRecords: false,
      packageJson: `/nonexistent/${id}/package.json`,
      meta: hydraosPackageMetaSchema.parse({
        id,
        frontend: { kind: 'bundled', entry: './frontend', ...(slots === undefined ? {} : { slots }) },
      }),
    });

    const barrel = frontendBarrel([key('host', { defines: ['host/panels'] }), key('plain')]);

    expect(barrel).toContain(
      'export const frontendSlotKeys: Readonly<Record<string, HydraosFrontendSlots>> = {"host":{"defines":["host/panels"]}};',
    );
  });
});
