// Proves the per-kind grant checks, the G1 to G6 problems with their fix blocks, and the declared ∩ granted capabilities.
import { CAPABILITY_KINDS, type CapabilityItem, type PluginManifest } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import type { GrantSetting } from './hydraos-config.js';
import type { InvalidGrant } from './overlay.js';
import {
  assertCapabilityGrants,
  capabilitiesOf,
  CapabilityGrantError,
  type GrantPlugin,
  resolveCapabilityGrants,
} from './resolve-grants.js';

declare module '@hydrahost/plugin-sdk' {
  interface HydraOsGateMap {
    'provision.authorize': { deviceId: string };
    'test.gate': { deviceId: string };
  }
}

const FILE = '/etc/hydraos/hydraos.config.json';
const PRESET = '@example/base-preset';

type Manifest = Pick<PluginManifest, 'allowedGates' | 'csp' | 'documents' | 'dataAccess' | 'routePolicy' | 'staffCsp'>;

function plugin(id: string, manifest: Manifest = {}, enabled = true): GrantPlugin {
  return { id, enabled, manifest, usesRecords: false };
}

function recordsPlugin(manifest: Manifest = {}, enabled = true): GrantPlugin {
  return { ...plugin('acme-records', manifest, enabled), usesRecords: true };
}

function grant(pluginId: string, item: CapabilityItem, layer: string = FILE): GrantSetting {
  return { pluginId, item, layer };
}

function resolve(
  plugins: GrantPlugin[],
  grants: GrantSetting[] = [],
  options: { file?: string | undefined; installed?: string[]; invalid?: InvalidGrant[] } = {},
) {
  return resolveCapabilityGrants({
    plugins,
    installedIds: new Set(options.installed ?? plugins.map((entry) => entry.id)),
    grants,
    file: 'file' in options ? options.file : FILE,
    invalid: options.invalid ?? [],
  });
}

describe('resolveCapabilityGrants', () => {
  it('fails G1 with the file fix block for one missing gate', () => {
    const table = resolve([plugin('acme-billing', { allowedGates: ['provision.authorize'] })]);

    expect(table.problems).toEqual([
      {
        level: 'fail',
        code: 'G1',
        message: [
          'Plugin "acme-billing" declares gate:provision.authorize, and no layer grants it.',
          'Fix: add this to /etc/hydraos/hydraos.config.json:',
          '  "grants": { "acme-billing": ["gate:provision.authorize"] }',
          'Or set HYDRAOS_PLUGIN_ACME_BILLING_GRANTS=gate:provision.authorize',
          'Or disable it: HYDRAOS_PLUGIN_ACME_BILLING_ENABLED=false',
        ].join('\n'),
      },
    ]);
    expect(table.rows).toEqual([
      {
        pluginId: 'acme-billing',
        declared: ['gate:provision.authorize'],
        granted: [],
        missing: ['gate:provision.authorize'],
        sources: {},
      },
    ]);
  });

  it('lists every missing item in one G1 problem', () => {
    const table = resolve([plugin('acme-billing', { allowedGates: ['test.gate'], dataAccess: 'full' })]);

    expect(table.problems).toHaveLength(1);
    expect(table.problems[0]?.message).toBe(
      [
        'Plugin "acme-billing" declares gate:test.gate and db:full, and no layer grants them.',
        'Fix: add this to /etc/hydraos/hydraos.config.json:',
        '  "grants": { "acme-billing": ["gate:test.gate", "db:full"] }',
        'Or set HYDRAOS_PLUGIN_ACME_BILLING_GRANTS=gate:test.gate,db:full',
        'Or disable it: HYDRAOS_PLUGIN_ACME_BILLING_ENABLED=false',
      ].join('\n'),
    );
  });

  it('prints the create fix when no operator file exists', () => {
    const table = resolve([plugin('acme-billing', { allowedGates: ['test.gate'] })], [], { file: undefined });

    expect(table.problems[0]?.message).toContain(
      'Fix: create hydraos.config.json, point HYDRAOS_CONFIG at it, and add:\n  { "grants": { "acme-billing": ["gate:test.gate"] } }',
    );
  });

  it('prints the typescript fix for a typescript operator file', () => {
    const table = resolve([plugin('acme-billing', { allowedGates: ['test.gate'] })], [], {
      file: '/etc/hydraos.config.ts',
    });

    expect(table.problems[0]?.message).toContain(
      "Fix: add this to /etc/hydraos.config.ts:\n  grants: { 'acme-billing': ['gate:test.gate'] },",
    );
  });

  it('passes a declared item that a layer grants and records the layer', () => {
    const table = resolve(
      [plugin('acme-billing', { allowedGates: ['test.gate'], dataAccess: 'full' })],
      [grant('acme-billing', 'gate:test.gate', PRESET), grant('acme-billing', 'db:full')],
    );

    expect(table.problems).toEqual([]);
    expect(table.rows).toEqual([
      {
        pluginId: 'acme-billing',
        declared: ['gate:test.gate', 'db:full'],
        granted: ['gate:test.gate', 'db:full'],
        missing: [],
        sources: { 'gate:test.gate': PRESET, 'db:full': FILE },
      },
    ]);
  });

  it('warns G2 for a granted item the plugin does not declare and keeps it out of the capabilities', () => {
    const manifest: Manifest = { allowedGates: ['test.gate'] };
    const grants = [grant('acme-billing', 'gate:test.gate'), grant('acme-billing', 'db:full', PRESET)];
    const table = resolve([plugin('acme-billing', manifest)], grants);

    expect(table.problems).toEqual([
      {
        level: 'warn',
        code: 'G2',
        message: `Plugin "acme-billing" does not declare db:full, granted by ${PRESET}; the grant is ignored.`,
      },
    ]);
    expect(table.capabilities.get('acme-billing')).toEqual({
      gates: ['test.gate'],
      csp: {},
      dataAccess: false,
      publicRoutes: [],
      staffCsp: {},
    });
  });

  it('fails G1 for a staff source that only a csp grant names', () => {
    const table = resolve(
      [plugin('acme-ops', { staffCsp: { scriptSrc: ['https://s.example'] } })],
      [grant('acme-ops', 'csp:https://s.example')],
    );

    expect(table.problems.map((problem) => problem.code)).toEqual(['G1', 'G2']);
    expect(table.problems[0]?.message).toContain('csp-staff:https://s.example');
    expect(table.problems[1]?.message).toContain('does not declare csp:https://s.example');
    expect(table.rows[0]?.missing).toEqual(['csp-staff:https://s.example']);
    expect(table.capabilities.get('acme-ops')).toEqual({
      gates: [],
      csp: {},
      dataAccess: false,
      publicRoutes: [],
      staffCsp: { scriptSrc: [] },
    });
  });

  it('gives the granted staff sources apart from the csp sources', () => {
    const table = resolve(
      [plugin('acme-ops', { staffCsp: { scriptSrc: ['https://s.example'] } })],
      [grant('acme-ops', 'csp-staff:https://s.example')],
    );

    expect(table.problems).toEqual([]);
    expect(table.capabilities.get('acme-ops')).toMatchObject({
      csp: {},
      staffCsp: { scriptSrc: ['https://s.example'] },
    });
  });

  it('gives no staff source from a csp grant', () => {
    const shared = { scriptSrc: ['https://s.example'] };
    const table = resolve(
      [plugin('acme-ops', { csp: shared, staffCsp: shared })],
      [grant('acme-ops', 'csp:https://s.example')],
    );

    expect(table.capabilities.get('acme-ops')?.csp.scriptSrc).toEqual(['https://s.example']);
    expect(table.capabilities.get('acme-ops')?.staffCsp.scriptSrc).toEqual([]);
  });

  it('gives no csp source from a csp-staff grant', () => {
    const shared = { scriptSrc: ['https://s.example'] };
    const table = resolve(
      [plugin('acme-ops', { csp: shared, staffCsp: shared })],
      [grant('acme-ops', 'csp-staff:https://s.example')],
    );

    expect(table.capabilities.get('acme-ops')?.csp.scriptSrc).toEqual([]);
    expect(table.capabilities.get('acme-ops')?.staffCsp.scriptSrc).toEqual(['https://s.example']);
    expect(table.rows[0]?.missing).toEqual(['csp:https://s.example']);
  });

  it('notes G3 for a grant whose plugin is not installed', () => {
    const table = resolve(
      [plugin('acme-billing')],
      [grant('ghost', 'gate:test.gate'), grant('ghost', 'db:full', PRESET)],
    );

    expect(table.problems).toEqual([
      {
        level: 'info',
        code: 'G3',
        message: `grants for "ghost" in ${FILE}, ${PRESET} name no installed plugin; ignored`,
      },
    ]);
    expect(table.rows).toEqual([{ pluginId: 'acme-billing', declared: [], granted: [], missing: [], sources: {} }]);
  });

  it('skips a disabled plugin', () => {
    const table = resolve(
      [plugin('acme-billing', { allowedGates: ['test.gate'] }, false)],
      [grant('acme-billing', 'db:full')],
    );

    expect(table.rows).toEqual([]);
    expect(table.problems).toEqual([]);
    expect(table.capabilities.size).toBe(0);
  });

  it('fails a db item other than db:full even when a layer grants it', () => {
    const table = resolve([plugin('acme-billing', { dataAccess: 'full' })], [grant('acme-billing', 'db:read')]);

    expect(table.problems.map((problem) => problem.code)).toEqual(['G1', 'G2']);
  });

  it('fails with G4 for each env grant piece that is not kind:value', () => {
    const table = resolve([plugin('foo', { dataAccess: 'full' })], [grant('foo', 'db:full')], {
      invalid: [{ variable: 'HYDRAOS_PLUGIN_FOO_GRANTS', piece: 'full' }],
    });

    expect(table.problems).toEqual([
      {
        level: 'fail',
        code: 'G4',
        message: [
          'HYDRAOS_PLUGIN_FOO_GRANTS holds an item that is not <kind>:<value>: "full"',
          'Fix: write each item as gate:<name>, csp:<source>, csp-staff:<source>, db:full or route:public:<route id>, with commas between items.',
        ].join('\n'),
      },
    ]);
    for (const kind of CAPABILITY_KINDS) expect(table.problems[0]?.message).toContain(` ${kind}:`);
    expect(table.rows.find((row) => row.pluginId === 'foo')?.missing).toEqual([]);
  });

  it('stops the boot for a public route with no grant and names the item', () => {
    const table = resolve([
      plugin('acme', { routePolicy: { default: 'tenant', public: ['getOffers', 'submitLead'] } }),
    ]);

    expect(table.problems).toHaveLength(1);
    expect(table.problems[0]?.level).toBe('fail');
    expect(table.problems[0]?.code).toBe('G1');
    expect(table.problems[0]?.message).toContain('route:public:getOffers and route:public:submitLead');
    expect(table.problems[0]?.message.split('\n')).toContain(
      'Or set HYDRAOS_PLUGIN_ACME_GRANTS=route:public:getOffers,route:public:submitLead',
    );
  });

  it('makes public only the declared routes that a layer grants', () => {
    const table = resolve(
      [plugin('acme', { routePolicy: { default: 'tenant', public: ['getOffers', 'submitLead'] } })],
      [grant('acme', 'route:public:getOffers'), grant('acme', 'route:public:other', PRESET)],
    );

    expect(table.capabilities.get('acme')?.publicRoutes).toEqual(['getOffers']);
    expect(table.problems.map((problem) => [problem.level, problem.code])).toEqual([
      ['fail', 'G1'],
      ['warn', 'G2'],
    ]);
    expect(table.problems[0]?.message).toContain('declares route:public:submitLead, and no layer grants it.');
    expect(table.problems[1]?.message).toContain('does not declare route:public:other');
  });

  it('reports a declared item that is not one token as G5', () => {
    const table = resolve([plugin('acme', { routePolicy: { default: 'tenant', public: ['a b'] } })]);

    expect(table.problems).toEqual([
      {
        level: 'fail',
        code: 'G5',
        message:
          'Plugin "acme" declares route:public:a b, and a capability item holds no space, ";" or ",".\nFix: change the manifest of the plugin.',
      },
    ]);
  });

  it('G6: fails a plugin that uses records and declares no data access', () => {
    const table = resolve([recordsPlugin()]);

    expect(table.problems).toEqual([
      {
        level: 'fail',
        code: 'G6',
        message: [
          'Plugin "acme-records" depends on @repo/active-record, and its manifest does not declare dataAccess: \'full\'.',
          "Fix: add dataAccess: 'full' to the manifest of the plugin, and grant db:full.",
          'Or disable it: HYDRAOS_PLUGIN_ACME_RECORDS_ENABLED=false',
        ].join('\n'),
      },
    ]);
  });

  it('G6: gives no problem when the plugin declares dataAccess full, and G1 when no layer grants db:full', () => {
    const declared = recordsPlugin({ dataAccess: 'full' });

    expect(resolve([declared]).problems.map((problem) => problem.code)).toEqual(['G1']);
    expect(resolve([declared], [grant('acme-records', 'db:full')]).problems).toEqual([]);
  });

  it('G6: skips a disabled plugin', () => {
    expect(resolve([recordsPlugin({}, false)]).problems).toEqual([]);
  });
});

describe('capabilitiesOf', () => {
  it('intersects csp per directive', () => {
    const manifest: Manifest = {
      csp: { connectSrc: ['https://app.example'], imgSrc: ['https://img.example'] },
      documents: [{ paths: ['/terminal'], csp: { scriptSrc: ['https://doc.example'] } }],
    };

    expect(
      capabilitiesOf(manifest, new Set<CapabilityItem>(['csp:https://doc.example', 'csp:https://img.example'])),
    ).toEqual({
      gates: [],
      csp: { connectSrc: [], imgSrc: ['https://img.example'], scriptSrc: ['https://doc.example'] },
      dataAccess: false,
      publicRoutes: [],
      staffCsp: {},
    });
  });

  it('the route check takes only route:public items', () => {
    const manifest: Manifest = { routePolicy: { default: 'tenant', public: ['getOffers', 'submitLead'] } };

    expect(capabilitiesOf(manifest, new Set<CapabilityItem>(['route:other:getOffers'])).publicRoutes).toEqual([]);
  });

  it('sets dataAccess only with db:full', () => {
    const manifest: Manifest = { dataAccess: 'full' };

    expect(capabilitiesOf(manifest, new Set<CapabilityItem>(['db:full'])).dataAccess).toBe(true);
    expect(capabilitiesOf(manifest, new Set<CapabilityItem>(['db:read'])).dataAccess).toBe(false);
    expect(capabilitiesOf({}, new Set<CapabilityItem>(['db:full'])).dataAccess).toBe(false);
  });
});

describe('assertCapabilityGrants', () => {
  function logger() {
    const warnings: string[] = [];
    const logs: string[] = [];
    return {
      warnings,
      logs,
      warn: (message: string) => {
        warnings.push(message);
      },
      log: (message: string) => {
        logs.push(message);
      },
    };
  }

  it('throws CapabilityGrantError with the bullet layout on a fail-level problem', () => {
    const table = resolve([plugin('acme-billing', { allowedGates: ['test.gate'] })]);
    const log = logger();

    expect(() => assertCapabilityGrants(table, log)).toThrow(CapabilityGrantError);
    expect(() => assertCapabilityGrants(table, log)).toThrow(
      [
        'capability grants failed (1 problem):',
        '  • Plugin "acme-billing" declares gate:test.gate, and no layer grants it.',
        '    Fix: add this to /etc/hydraos/hydraos.config.json:',
        '      "grants": { "acme-billing": ["gate:test.gate"] }',
        '    Or set HYDRAOS_PLUGIN_ACME_BILLING_GRANTS=gate:test.gate',
        '    Or disable it: HYDRAOS_PLUGIN_ACME_BILLING_ENABLED=false',
      ].join('\n'),
    );
  });

  it('logs a warning and an info line without throwing', () => {
    const table = resolve(
      [plugin('acme-billing')],
      [grant('acme-billing', 'gate:test.gate'), grant('ghost', 'db:full')],
    );
    const log = logger();

    expect(() => assertCapabilityGrants(table, log)).not.toThrow();
    expect(log.warnings).toEqual([
      `Plugin "acme-billing" does not declare gate:test.gate, granted by ${FILE}; the grant is ignored.`,
    ]);
    expect(log.logs).toEqual([`grants for "ghost" in ${FILE} name no installed plugin; ignored`]);
  });
});
