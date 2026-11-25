// table tests for the contract resolver: each row reason and the exact text of each boot problem.
// fixtures stand in for discovered packages and for the merged bind and prefer settings of the layers.
import { describe, expect, it } from 'vitest';

import type { BindSetting, PreferSetting } from './hydraos-config.js';
import {
  assertContractBindings,
  ContractBindingError,
  type ContractBindingLogger,
  type ContractBindingTable,
  type ContractDeclarationInput,
  type ContractDefinitionInput,
  type ContractPlugin,
  type ContractSettings,
  type ProvidedContractInput,
  resolveContractBindings,
} from './resolve-contracts.js';

const FILE = '/etc/hydraos/hydraos.config.json';
const PRESET = '@hydrahost/managed-edition/preset';

const GEOCODER: ContractDefinitionInput = { id: 'hydraos/geocoder/v1', cardinality: 'one', runsOn: 'hub' };
const LEADS: ContractDefinitionInput = {
  id: 'hydraos/lead-capture/v1',
  cardinality: 'one',
  runsOn: 'web',
  slots: ['inventory-page-extras', 'inventory-item-cta'],
};
const EMAIL: ContractDefinitionInput = {
  id: 'hydraos/email-transport/v1',
  cardinality: 'one',
  runsOn: 'hub',
  fallback: 'core-smtp',
};
const FABRIC: ContractDefinitionInput = {
  id: 'hydraos/east-west-fabric/v1',
  cardinality: 'one-per-key',
  runsOn: 'hub',
  keys: ['ROCE', 'ETHERNET', 'INFINIBAND'],
};
const SDN: ContractDefinitionInput = { id: 'hydraos/sdn-provider/v1', cardinality: 'many', runsOn: 'hub' };
const POLICY: ContractDefinitionInput = {
  id: 'hydraos/operator-policy/v1',
  cardinality: 'one',
  runsOn: 'hub',
  fallback: 'core-designation',
  selection: 'explicit',
};
const BILLING: ContractDefinitionInput = {
  id: 'hydraos/billing/v1',
  cardinality: 'one',
  runsOn: 'hub',
  presence: true,
};
const CRM: ContractDefinitionInput = { id: 'hydraos/crm/v1', cardinality: 'one', runsOn: 'hub' };
const CORE = [GEOCODER, LEADS, EMAIL, FABRIC, SDN, POLICY, BILLING, CRM];

const quiet: ContractBindingLogger = { log: () => undefined, warn: () => undefined };

function plugin(
  id: string,
  declarations: ContractDeclarationInput = {},
  options: Partial<Omit<ContractPlugin, 'id' | 'declarations'>> = {},
): ContractPlugin {
  return {
    id,
    packageName: `@hydrahost/plugin-${id}`,
    enabled: true,
    off: '',
    hasBackendModule: true,
    hasFrontend: true,
    declarations,
    ...options,
  };
}

function provides(id: string, ...contracts: ProvidedContractInput[]): ContractPlugin {
  return plugin(id, { provides: contracts });
}

function bind(
  contract: string,
  value: string,
  options: { key?: string; layer?: string; basePreset?: boolean } = {},
): BindSetting {
  return {
    contract,
    ...(options.key === undefined ? {} : { key: options.key }),
    plugin: value,
    layer: options.layer ?? FILE,
    basePreset: options.basePreset ?? false,
  };
}

function prefer(contract: string, plugins: string[]): PreferSetting {
  return { contract, plugins, layer: PRESET };
}

function resolve(plugins: ContractPlugin[], settings: Partial<ContractSettings> = {}): ContractBindingTable {
  return resolveContractBindings({ core: CORE, plugins, settings: { bind: [], prefer: [], file: FILE, ...settings } });
}

function rowOf(table: ContractBindingTable, contract: string, key?: string) {
  return table.rows.find((row) => row.contract === contract && row.key === key);
}

function bootFailure(table: ContractBindingTable): string {
  try {
    assertContractBindings(table, quiet);
  } catch (error) {
    if (error instanceof ContractBindingError) return error.message;
    throw error;
  }
  throw new Error('assertContractBindings did not throw');
}

function declarationFailure(plugins: ContractPlugin[]): string {
  try {
    resolve(plugins);
  } catch (error) {
    if (error instanceof ContractBindingError) return error.message;
    throw error;
  }
  throw new Error('resolveContractBindings did not throw');
}

const TWO_GEOCODERS = [provides('google-maps-geocoding', GEOCODER.id), provides('radar-geocoding', GEOCODER.id)];

describe('contract binding rows', () => {
  it('binds the plugin that a bind entry names, with its layer', () => {
    const table = resolve(TWO_GEOCODERS, { bind: [bind(GEOCODER.id, 'radar-geocoding')] });

    expect(rowOf(table, GEOCODER.id)).toEqual({
      contract: GEOCODER.id,
      cardinality: 'one',
      runsOn: 'hub',
      provider: 'radar-geocoding',
      candidates: ['google-maps-geocoding', 'radar-geocoding'],
      reason: 'bind',
      layer: FILE,
      definedBy: 'hydraos',
      slots: [],
    });
    expect(table.problems).toEqual([]);
  });

  it('binds the only candidate', () => {
    const table = resolve([provides('radar-geocoding', GEOCODER.id)]);

    expect(rowOf(table, GEOCODER.id)).toMatchObject({ provider: 'radar-geocoding', reason: 'only-candidate' });
    expect(rowOf(table, GEOCODER.id)).not.toHaveProperty('layer');
  });

  it('runs the owner fallback when no plugin provides the contract', () => {
    expect(rowOf(resolve([]), EMAIL.id)).toEqual({
      contract: EMAIL.id,
      cardinality: 'one',
      runsOn: 'hub',
      provider: null,
      candidates: [],
      reason: 'owner-fallback',
      fallback: 'core-smtp',
      definedBy: 'hydraos',
      slots: [],
    });
  });

  it('turns a contract with no candidate and no fallback off', () => {
    expect(rowOf(resolve([]), GEOCODER.id)).toMatchObject({ provider: null, reason: 'no-candidate' });
  });

  it('takes the first prefer entry that is a candidate and turns the other grouped slots off', () => {
    const table = resolve([provides('hubspot-leads', LEADS.id), provides('salesforce-leads', LEADS.id)], {
      prefer: [prefer(LEADS.id, ['zoho-leads', 'salesforce-leads', 'hubspot-leads'])],
    });

    expect(rowOf(table, LEADS.id)).toEqual({
      contract: LEADS.id,
      cardinality: 'one',
      runsOn: 'web',
      provider: 'salesforce-leads',
      candidates: ['hubspot-leads', 'salesforce-leads'],
      reason: 'prefer',
      layer: PRESET,
      definedBy: 'hydraos',
      slots: ['inventory-page-extras', 'inventory-item-cta'],
    });
    expect(table.problems).toEqual([
      {
        level: 'info',
        code: 'I2',
        message: `prefer in ${PRESET} for "hydraos/lead-capture/v1" skips zoho-leads: no installed plugin has that id`,
      },
      {
        level: 'info',
        code: 'I5',
        message:
          'hubspot-leads provides "hydraos/lead-capture/v1". salesforce-leads holds the binding (prefer). ' +
          'The grouped slots inventory-page-extras, inventory-item-cta of hubspot-leads are off',
      },
    ]);
  });

  it('keeps every candidate of a many contract and warns that each record picks one', () => {
    const table = resolve([provides('netris', SDN.id), provides('acme-sdn', SDN.id)]);

    expect(rowOf(table, SDN.id)).toMatchObject({
      provider: null,
      candidates: ['acme-sdn', 'netris'],
      reason: 'every-candidate',
    });
    expect(table.problems).toEqual([
      {
        level: 'warn',
        code: 'W1',
        message:
          '"hydraos/sdn-provider/v1" has 2 candidates (acme-sdn, netris). Each record picks one. ' +
          'A record with no choice fails the operation',
      },
    ]);
  });

  it('turns a many contract with no enabled provider off as no-candidate', () => {
    const logs: string[] = [];
    const table = resolve([plugin('netris', { provides: [SDN.id] }, { enabled: false, off: 'it is disabled' })]);

    assertContractBindings(table, { log: (line) => logs.push(line), warn: (line) => logs.push(line) });

    expect(rowOf(table, SDN.id)).toMatchObject({ provider: null, candidates: [], reason: 'no-candidate' });
    expect(table.problems).toEqual([]);
    expect(logs).toContain('contract hydraos/sdn-provider/v1: off (no candidate)');
  });

  it('resolves each closed key of a one-per-key contract', () => {
    const table = resolve([provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })]);

    expect(
      table.rows.filter((row) => row.contract === FABRIC.id).map((row) => [row.key, row.provider, row.reason]),
    ).toEqual([
      ['ROCE', null, 'no-candidate'],
      ['ETHERNET', null, 'no-candidate'],
      ['INFINIBAND', 'ufm', 'only-candidate'],
    ]);
  });

  it('binds a presence contract to a provider with no backend module', () => {
    const table = resolve([plugin('commerce', { provides: [BILLING.id] }, { hasBackendModule: false })]);

    expect(rowOf(table, BILLING.id)).toMatchObject({ provider: 'commerce', reason: 'only-candidate' });
  });

  it('reads definitions from enabled plugins only', () => {
    const greeter = (owner: string): ContractDefinitionInput => ({
      id: `${owner}/greeter/v1`,
      cardinality: 'one',
      runsOn: 'hub',
    });
    const table = resolve([
      plugin('acme', { defines: [greeter('acme')] }, { enabled: false, off: 'its hydraos key disables it' }),
      plugin('beta', { defines: [greeter('beta')] }),
    ]);

    expect(rowOf(table, 'acme/greeter/v1')).toBeUndefined();
    expect(rowOf(table, 'beta/greeter/v1')).toMatchObject({ definedBy: 'beta', reason: 'no-candidate' });
  });

  it('sorts the rows by contract id and records the operator file', () => {
    const table = resolve([]);

    expect(table.rows.map((row) => (row.key === undefined ? row.contract : `${row.contract} ${row.key}`))).toEqual([
      'hydraos/billing/v1',
      'hydraos/crm/v1',
      'hydraos/east-west-fabric/v1 ROCE',
      'hydraos/east-west-fabric/v1 ETHERNET',
      'hydraos/east-west-fabric/v1 INFINIBAND',
      'hydraos/email-transport/v1',
      'hydraos/geocoder/v1',
      'hydraos/lead-capture/v1',
      'hydraos/operator-policy/v1',
      'hydraos/sdn-provider/v1',
    ]);
    expect(table.configFile).toEqual({ path: FILE, format: 'json' });
  });
});

describe('the contest boot error', () => {
  it('prints every line of the two-geocoder contest', () => {
    expect(bootFailure(resolve(TWO_GEOCODERS))).toBe(
      [
        'contract bindings failed (1 problem):',
        '  • hydraos/geocoder/v1 takes one provider, and 2 enabled plugins provide it: google-maps-geocoding, radar-geocoding.',
        '    No bind entry and no prefer list picks one.',
        '    Fix: add this to /etc/hydraos/hydraos.config.json:',
        '      "bind": { "hydraos/geocoder/v1": "google-maps-geocoding" }',
        '    Or disable all but one: HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false',
      ].join('\n'),
    );
  });

  it.each<[string, ContractPlugin[], Partial<ContractSettings>, string[]]>([
    [
      'a TypeScript operator file',
      TWO_GEOCODERS,
      { file: '/etc/hydraos/hydraos.config.ts' },
      [
        'hydraos/geocoder/v1 takes one provider, and 2 enabled plugins provide it: google-maps-geocoding, radar-geocoding.',
        'No bind entry and no prefer list picks one.',
        'Fix: add this to /etc/hydraos/hydraos.config.ts:',
        "  bind: { 'hydraos/geocoder/v1': 'google-maps-geocoding' },",
        'Or disable all but one: HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false',
      ],
    ],
    [
      'no operator file',
      TWO_GEOCODERS,
      { file: undefined },
      [
        'hydraos/geocoder/v1 takes one provider, and 2 enabled plugins provide it: google-maps-geocoding, radar-geocoding.',
        'No bind entry and no prefer list picks one.',
        'Fix: create hydraos.config.json, point HYDRAOS_CONFIG at it, and add:',
        '  { "bind": { "hydraos/geocoder/v1": "google-maps-geocoding" } }',
        'Or disable all but one: HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false',
      ],
    ],
    [
      'an operator file that already has bind',
      [...TWO_GEOCODERS, provides('acme-crm', CRM.id)],
      { bind: [bind(CRM.id, 'acme-crm')] },
      [
        'hydraos/geocoder/v1 takes one provider, and 2 enabled plugins provide it: google-maps-geocoding, radar-geocoding.',
        'No bind entry and no prefer list picks one.',
        'Fix: add this entry to "bind" in /etc/hydraos/hydraos.config.json:',
        '  "hydraos/geocoder/v1": "google-maps-geocoding"',
        'Or disable all but one: HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false',
      ],
    ],
    [
      'three candidates',
      [...TWO_GEOCODERS, provides('mapbox-geocoding', GEOCODER.id)],
      {},
      [
        'hydraos/geocoder/v1 takes one provider, and 3 enabled plugins provide it: google-maps-geocoding, mapbox-geocoding, radar-geocoding.',
        'No bind entry and no prefer list picks one.',
        'Fix: add this to /etc/hydraos/hydraos.config.json:',
        '  "bind": { "hydraos/geocoder/v1": "google-maps-geocoding" }',
        'Or disable all but one: HYDRAOS_PLUGIN_MAPBOX_GEOCODING_ENABLED=false HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false',
      ],
    ],
    [
      'a one-per-key contract',
      [
        provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' }),
        provides('acme-fabric', { contract: FABRIC.id, key: 'INFINIBAND' }),
      ],
      {},
      [
        'hydraos/east-west-fabric/v1 for key INFINIBAND takes one provider, and 2 enabled plugins provide it: acme-fabric, ufm.',
        'No bind entry and no prefer list picks one.',
        'Fix: add this to /etc/hydraos/hydraos.config.json:',
        '  "bind": { "hydraos/east-west-fabric/v1": { "INFINIBAND": "acme-fabric" } }',
        'Or disable all but one: HYDRAOS_PLUGIN_UFM_ENABLED=false',
      ],
    ],
  ])('writes the fix line for %s', (_label, plugins, settings, lines) => {
    expect(resolve(plugins, settings).problems).toEqual([{ level: 'fail', code: 'B5', message: lines.join('\n') }]);
  });

  it('fails the contest after a prefer list that names no candidate', () => {
    const table = resolve(TWO_GEOCODERS, { prefer: [prefer(GEOCODER.id, ['mapbox-geocoding'])] });

    expect(table.problems.map((problem) => problem.code)).toEqual(['I2', 'B5']);
    expect(rowOf(table, GEOCODER.id)).toMatchObject({ provider: null, reason: 'contest' });
  });
});

describe('bind and prefer problems', () => {
  it.each<[string, ContractPlugin[], Partial<ContractSettings>, 'fail' | 'info', string]>([
    [
      'B1',
      [],
      { bind: [bind('acme/greeter/v1', 'acme')] },
      'fail',
      `bind in ${FILE} names "acme/greeter/v1", and no enabled plugin or core contract defines it`,
    ],
    [
      'B3',
      [provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })],
      { bind: [bind(FABRIC.id, 'ufm')] },
      'fail',
      `bind in ${FILE} sets "hydraos/east-west-fabric/v1" to a plugin id, but it takes one provider per key: ` +
        'ROCE, ETHERNET, INFINIBAND. Write "bind": { "hydraos/east-west-fabric/v1": { "INFINIBAND": "ufm" } }',
    ],
    [
      'B3',
      [provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' }), provides('radar-geocoding', GEOCODER.id)],
      { bind: [bind(FABRIC.id, 'radar-geocoding')] },
      'fail',
      `bind in ${FILE} sets "hydraos/east-west-fabric/v1" to radar-geocoding, which is not a candidate: ` +
        'it does not provide hydraos/east-west-fabric/v1. It takes one provider per key: ROCE, ETHERNET, INFINIBAND. ' +
        'Write "bind": { "hydraos/east-west-fabric/v1": { "INFINIBAND": "ufm" } }',
    ],
    [
      'B3',
      [],
      { bind: [bind(FABRIC.id, 'acme')] },
      'fail',
      `bind in ${FILE} sets "hydraos/east-west-fabric/v1" to acme, which is not a candidate: ` +
        'no installed plugin has that id. It takes one provider per key: ROCE, ETHERNET, INFINIBAND. ' +
        'Write "bind": { "hydraos/east-west-fabric/v1": { "ROCE": "<plugin id>" } }',
    ],
    [
      'B3',
      [provides('radar-geocoding', GEOCODER.id)],
      { bind: [bind(GEOCODER.id, 'radar-geocoding', { key: 'EU' })] },
      'fail',
      `bind in ${FILE} sets "hydraos/geocoder/v1" per key (EU), but it takes one provider. ` +
        'Write "bind": { "hydraos/geocoder/v1": "radar-geocoding" }',
    ],
    [
      'B4',
      [provides('netris', SDN.id)],
      { bind: [bind(SDN.id, 'netris')] },
      'fail',
      `bind in ${FILE} names "hydraos/sdn-provider/v1", which keeps every candidate active. ` +
        'Each record picks its provider. Disable a plugin to remove it',
    ],
    [
      'B6',
      [provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })],
      { prefer: [prefer(FABRIC.id, ['ufm'])] },
      'fail',
      `prefer in ${PRESET} names "hydraos/east-west-fabric/v1", which takes one provider per key. Use bind`,
    ],
    [
      'B6',
      [provides('netris', SDN.id)],
      { prefer: [prefer(SDN.id, ['netris'])] },
      'fail',
      `prefer in ${PRESET} names "hydraos/sdn-provider/v1", which takes every candidate. Use bind`,
    ],
    [
      'B7',
      [provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })],
      { bind: [bind(FABRIC.id, 'ufm', { key: 'OMNIPATH' })] },
      'fail',
      `bind in ${FILE} names key OMNIPATH for "hydraos/east-west-fabric/v1". Its keys are ROCE, ETHERNET, INFINIBAND`,
    ],
    [
      'I3',
      [],
      { prefer: [prefer('acme/greeter/v1', ['acme'])] },
      'info',
      `prefer in ${PRESET} names "acme/greeter/v1", and no enabled plugin or core contract defines it. Ignored`,
    ],
    [
      'I4',
      [provides('acme', 'acme/greeter/v1')],
      {},
      'info',
      'plugin acme provides "acme/greeter/v1", and no enabled plugin or core contract defines it. The provision is inert',
    ],
  ])('reports %s', (code, plugins, settings, level, message) => {
    expect(resolve(plugins, settings).problems).toEqual([{ level, code, message }]);
  });
});

describe('a bind entry that names no candidate', () => {
  const google = provides('google-maps-geocoding', GEOCODER.id);
  const radarOff = (off: string): ContractPlugin =>
    plugin('radar-geocoding', { provides: [GEOCODER.id] }, { enabled: false, off });

  it.each<[string, ContractPlugin[], BindSetting, string[]]>([
    [
      'a plugin that is not installed',
      [google],
      bind(GEOCODER.id, 'radar'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to radar, which is not a candidate: no installed plugin has that id. ` +
          'Candidates: google-maps-geocoding',
      ],
    ],
    [
      'a package name',
      [google, plugin('acme-geocoding', { provides: [GEOCODER.id] }, { packageName: 'hydraos-plugin-acme' })],
      bind(GEOCODER.id, 'hydraos-plugin-acme'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to hydraos-plugin-acme, which is not a candidate: no installed plugin has that id. ` +
          'Candidates: acme-geocoding, google-maps-geocoding',
        'bind takes plugin ids: the id of hydraos-plugin-acme is acme-geocoding',
      ],
    ],
    [
      'a plugin that a layer disables',
      [google, radarOff('HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED disables it')],
      bind(GEOCODER.id, 'radar-geocoding'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to radar-geocoding, which is not a candidate: ` +
          'HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED disables it. Candidates: google-maps-geocoding',
      ],
    ],
    [
      'a plugin that its hydraos key disables',
      [google, radarOff('its hydraos key disables it')],
      bind(GEOCODER.id, 'radar-geocoding'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to radar-geocoding, which is not a candidate: ` +
          'its hydraos key disables it. Candidates: google-maps-geocoding',
      ],
    ],
    [
      'a plugin that is not configured',
      [google, radarOff('it is not configured')],
      bind(GEOCODER.id, 'radar-geocoding'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to radar-geocoding, which is not a candidate: ` +
          'it is not configured. Candidates: google-maps-geocoding',
      ],
    ],
    [
      'a plugin that does not provide the contract',
      [google, plugin('radar-geocoding')],
      bind(GEOCODER.id, 'radar-geocoding'),
      [
        `bind in ${FILE} sets "hydraos/geocoder/v1" to radar-geocoding, which is not a candidate: ` +
          'it does not provide hydraos/geocoder/v1. Candidates: google-maps-geocoding',
      ],
    ],
    [
      'a base preset layer',
      [],
      bind(GEOCODER.id, 'radar-geocoding', { layer: PRESET, basePreset: true }),
      [
        `bind in ${PRESET} sets "hydraos/geocoder/v1" to radar-geocoding, which is not a candidate: ` +
          'no installed plugin has that id. Candidates: none',
        'Or set HYDRAOS_BASE_PRESET=@hydrahost/preset-recommended to replace that preset',
      ],
    ],
    [
      'a key of a one-per-key contract',
      [provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })],
      bind(FABRIC.id, 'acme-fabric', { key: 'INFINIBAND' }),
      [
        `bind in ${FILE} sets "hydraos/east-west-fabric/v1" key INFINIBAND to acme-fabric, which is not a candidate: ` +
          'no installed plugin has that id. Candidates: ufm',
      ],
    ],
  ])('names why for %s', (_label, plugins, setting, lines) => {
    expect(resolve(plugins, { bind: [setting] }).problems).toEqual([
      { level: 'fail', code: 'B2', message: lines.join('\n') },
    ]);
  });
});

describe('explicit selection', () => {
  const managed = provides('managed-edition', POLICY.id);

  it('fails boot when candidates exist and no bind entry picks one', () => {
    const table = resolve([managed]);

    expect(rowOf(table, POLICY.id)).toMatchObject({
      provider: null,
      candidates: ['managed-edition'],
      reason: 'explicit-unbound',
    });
    expect(table.problems).toEqual([
      {
        level: 'fail',
        code: 'B8',
        message: [
          'hydraos/operator-policy/v1 takes an explicit bind, and 1 enabled plugin provides it: managed-edition.',
          'Only a bind entry picks its provider. A base preset can bind it: check HYDRAOS_BASE_PRESET.',
          'Fix: add this to /etc/hydraos/hydraos.config.json:',
          '  "bind": { "hydraos/operator-policy/v1": "managed-edition" }',
          'Or disable it: HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED=false',
        ].join('\n'),
      },
    ]);
  });

  it('binds through a base preset bind entry', () => {
    const table = resolve([managed], {
      bind: [bind(POLICY.id, 'managed-edition', { layer: PRESET, basePreset: true })],
    });

    expect(rowOf(table, POLICY.id)).toMatchObject({ provider: 'managed-edition', reason: 'bind', layer: PRESET });
    expect(table.problems).toEqual([]);
  });

  it('takes neither a prefer list nor a single candidate as a choice', () => {
    const table = resolve([managed], { prefer: [prefer(POLICY.id, ['managed-edition'])] });

    expect(rowOf(table, POLICY.id)).toMatchObject({ reason: 'explicit-unbound' });
    expect(table.problems.map((problem) => problem.code)).toEqual(['B8']);
  });

  it('runs the owner fallback when no plugin provides it', () => {
    const table = resolve([]);

    expect(rowOf(table, POLICY.id)).toMatchObject({ reason: 'owner-fallback', fallback: 'core-designation' });
    expect(table.problems).toEqual([]);
  });
});

describe('requirements', () => {
  const bidAsk = (declarations: ContractDeclarationInput, options: Partial<ContractPlugin> = {}): ContractPlugin =>
    plugin('bid-ask', declarations, options);

  it.each<[string, ContractPlugin[], string[]]>([
    ['a contract with no candidate', [bidAsk({ requires: [CRM.id] })], ['R1']],
    ['a contract that nothing defines', [bidAsk({ requires: ['acme/greeter/v1'] })], ['R1']],
    ['a contract with an owner fallback', [bidAsk({ requires: [EMAIL.id] })], []],
    ['a many contract with a candidate', [bidAsk({ requires: [SDN.id] }), provides('netris', SDN.id)], []],
    [
      'a keyed contract with a bound key',
      [bidAsk({ requires: [FABRIC.id] }), provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' })],
      [],
    ],
    ['an optional contract', [bidAsk({ optional: [CRM.id] })], []],
    ['a disabled plugin', [bidAsk({ requires: [CRM.id] }, { enabled: false, off: 'its hydraos key disables it' })], []],
    ['a contest, which already fails', [bidAsk({ requires: [GEOCODER.id] }), ...TWO_GEOCODERS], ['B5']],
  ])('checks %s', (_label, plugins, codes) => {
    expect(resolve(plugins).problems.map((problem) => problem.code)).toEqual(codes);
  });

  it('names the cause and the plugin to disable', () => {
    expect(
      resolve([bidAsk({ requires: [CRM.id, 'acme/greeter/v1'] })]).problems.map((problem) => problem.message),
    ).toEqual([
      'plugin bid-ask requires "hydraos/crm/v1", and no provider is bound and no owner fallback runs (no candidate). ' +
        'Enable a provider, or disable bid-ask: HYDRAOS_PLUGIN_BID_ASK_ENABLED=false',
      'plugin bid-ask requires "acme/greeter/v1", and no provider is bound and no owner fallback runs (no enabled plugin defines it). ' +
        'Enable a provider, or disable bid-ask: HYDRAOS_PLUGIN_BID_ASK_ENABLED=false',
    ]);
  });
});

describe('declaration checks', () => {
  const greeter: ContractDefinitionInput = { id: 'acme/greeter/v1', cardinality: 'one', runsOn: 'hub' };

  it.each<[string, ContractPlugin, string]>([
    [
      'A1',
      plugin('acme', { defines: [{ ...greeter, id: 'acme/Greeter' }] }),
      'plugin acme defines "acme/Greeter": a contract id is <owner>/<name>/v<major>, for example acme/power-source/v1',
    ],
    [
      'A2',
      plugin('acme', { defines: [{ ...greeter, id: 'beta/greeter/v1' }] }),
      'plugin acme defines "beta/greeter/v1": a plugin defines contracts only under "acme/". Core owns "hydraos/"',
    ],
    ['A3', plugin('acme', { defines: [greeter, greeter] }), 'plugin acme defines "acme/greeter/v1" twice'],
    [
      'A4',
      plugin('acme', {
        defines: [{ id: 'acme/hooks/v1', cardinality: 'many', runsOn: 'hub', slots: ['dashboard-widget'] }],
      }),
      'plugin acme defines "acme/hooks/v1" with slots, which only a one contract takes',
    ],
    [
      'A4',
      plugin('acme', { defines: [{ ...greeter, keys: ['EU'] }] }),
      'plugin acme defines "acme/greeter/v1" with keys, which only a one-per-key contract takes',
    ],
    [
      'A4',
      plugin('acme', { defines: [{ ...greeter, presence: true, fallback: 'core-greeter' }] }),
      'plugin acme defines "acme/greeter/v1" with presence, which only a one contract that runs on the hub, with no fallback and no slots, takes',
    ],
    [
      'A5',
      plugin('acme', { requires: ['crm'] }),
      'plugin acme lists "crm" under requires: requires and optional take contract ids only, such as hydraos/crm/v1',
    ],
    [
      'A5',
      plugin('acme', { optional: ['crm'] }),
      'plugin acme lists "crm" under optional: requires and optional take contract ids only, such as hydraos/crm/v1',
    ],
    [
      'A6',
      plugin('acme', { requires: [CRM.id], optional: [CRM.id] }),
      'plugin acme lists "hydraos/crm/v1" under both requires and optional',
    ],
    ['A7', provides('acme', GEOCODER.id, GEOCODER.id), 'plugin acme provides "hydraos/geocoder/v1" twice'],
    [
      'A7',
      provides('acme', { contract: FABRIC.id, key: 'INFINIBAND' }, { contract: FABRIC.id, key: 'INFINIBAND' }),
      'plugin acme provides "hydraos/east-west-fabric/v1" for key INFINIBAND twice',
    ],
    [
      'A8',
      plugin('acme', { provides: [GEOCODER.id] }, { hasBackendModule: false }),
      'plugin acme provides "hydraos/geocoder/v1", which runs on the hub, but has no backendModule to supply it',
    ],
    [
      'A9',
      plugin('acme', { provides: [LEADS.id] }, { hasFrontend: false }),
      'plugin acme provides "hydraos/lead-capture/v1", which runs on the web, but the package has no frontend',
    ],
    [
      'A10',
      provides('acme', FABRIC.id),
      "plugin acme provides \"hydraos/east-west-fabric/v1\" with no key: it takes one provider per key (ROCE, ETHERNET, INFINIBAND). Write { contract: 'hydraos/east-west-fabric/v1', key: 'ROCE' }",
    ],
    [
      'A10',
      provides('acme', { contract: GEOCODER.id, key: 'EU' }),
      'plugin acme provides "hydraos/geocoder/v1" for key EU: it takes no key. Write \'hydraos/geocoder/v1\'',
    ],
    [
      'A10',
      provides('acme', { contract: FABRIC.id, key: 'infiniband' }),
      'plugin acme provides "hydraos/east-west-fabric/v1" for key infiniband: a key matches ^[A-Z][A-Z0-9_]*$, such as INFINIBAND',
    ],
    [
      'A10',
      provides('acme', { contract: FABRIC.id, key: 'OMNIPATH' }),
      'plugin acme provides "hydraos/east-west-fabric/v1" for key OMNIPATH: its keys are ROCE, ETHERNET, INFINIBAND',
    ],
    [
      'A11',
      plugin('acme', { defines: [{ ...greeter, id: 'acme/leads/v1', runsOn: 'web', slots: ['inventory-item-cta'] }] }),
      'slot inventory-item-cta is grouped by both "hydraos/lead-capture/v1" and "acme/leads/v1"',
    ],
  ])('throws %s', (_code, declared, message) => {
    expect(declarationFailure([declared])).toBe(`contract bindings failed (1 problem):\n  • ${message}`);
  });

  it('checks the declarations of a disabled plugin', () => {
    const disabled = plugin('acme', { requires: ['crm'] }, { enabled: false, off: 'its hydraos key disables it' });

    expect(declarationFailure([disabled])).toContain('plugin acme lists "crm" under requires');
  });

  it('prints every declaration problem in one error', () => {
    const declared = plugin('acme', { defines: [{ ...greeter, id: 'acme/Greeter' }], requires: ['crm'] });

    expect(declarationFailure([declared]).split('\n')).toEqual([
      'contract bindings failed (2 problems):',
      '  • plugin acme defines "acme/Greeter": a contract id is <owner>/<name>/v<major>, for example acme/power-source/v1',
      '  • plugin acme lists "crm" under requires: requires and optional take contract ids only, such as hydraos/crm/v1',
    ]);
  });
});

describe('assertContractBindings', () => {
  it('logs one line for each row, then the notices', () => {
    const logs: string[] = [];
    const warnings: string[] = [];
    const table = resolve(
      [
        provides('commerce', BILLING.id),
        provides('ufm', { contract: FABRIC.id, key: 'INFINIBAND' }),
        provides('radar-geocoding', GEOCODER.id),
        provides('hubspot-leads', LEADS.id),
        provides('salesforce-leads', LEADS.id),
        provides('managed-edition', POLICY.id),
        provides('netris', SDN.id),
        provides('acme-sdn', SDN.id),
      ],
      {
        bind: [bind(POLICY.id, 'managed-edition', { layer: PRESET, basePreset: true })],
        prefer: [prefer(LEADS.id, ['salesforce-leads', 'hubspot-leads'])],
      },
    );

    assertContractBindings(table, { log: (line) => logs.push(line), warn: (line) => warnings.push(line) });

    expect(logs).toEqual([
      'contract hydraos/billing/v1: commerce (only-candidate)',
      'contract hydraos/crm/v1: off (no candidate)',
      'contract hydraos/east-west-fabric/v1 ROCE: off (no candidate)',
      'contract hydraos/east-west-fabric/v1 ETHERNET: off (no candidate)',
      'contract hydraos/east-west-fabric/v1 INFINIBAND: ufm (only-candidate)',
      'contract hydraos/email-transport/v1: core-smtp (owner fallback)',
      'contract hydraos/geocoder/v1: radar-geocoding (only-candidate)',
      `contract hydraos/lead-capture/v1: salesforce-leads (prefer, ${PRESET})`,
      `contract hydraos/operator-policy/v1: managed-edition (bind, ${PRESET})`,
      'contract hydraos/sdn-provider/v1: acme-sdn, netris (every candidate)',
      'hubspot-leads provides "hydraos/lead-capture/v1". salesforce-leads holds the binding (prefer). ' +
        'The grouped slots inventory-page-extras, inventory-item-cta of hubspot-leads are off',
    ]);
    expect(warnings).toEqual([
      '"hydraos/sdn-provider/v1" has 2 candidates (acme-sdn, netris). Each record picks one. ' +
        'A record with no choice fails the operation',
    ]);
  });

  it('throws every fail-level problem in one error and logs nothing', () => {
    const logs: string[] = [];
    const table = resolve([
      ...TWO_GEOCODERS,
      provides('hubspot-leads', LEADS.id),
      provides('salesforce-leads', LEADS.id),
    ]);

    expect(() =>
      assertContractBindings(table, { log: (line) => logs.push(line), warn: (line) => logs.push(line) }),
    ).toThrow('contract bindings failed (2 problems):');
    expect(logs).toEqual([]);
  });
});
