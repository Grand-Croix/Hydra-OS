// proves the host registry serves attached implementations, fails closed on unattached or unbound rows,
// and applies the cardinality, presence, scope and stored-choice rules.
import { getContractToken, type ContractId } from '@hydrahost/plugin-sdk';
import { type ContractBindingRow, type ContractBindingTable } from '@hydrahost/plugins-config';
import { describe, expect, it } from 'vitest';

import {
  contractDefinitionMap,
  declaredContractIds,
  type ExpectedImplementation,
  expectedImplementations,
  HostContractRegistry,
} from '../host-contract-registry';

interface Notifier {
  notify(message: string): string;
}

declare module '@hydrahost/plugin-sdk' {
  interface PluginContractImplementations {
    'acme/notifier/v1': Notifier;
    'acme/fallback/v1': Notifier;
    'acme/off/v1': Notifier;
    'acme/explicit/v1': Notifier;
    'acme/fabric/v1': Notifier;
    'acme/sink/v1': Notifier;
    'acme/solo/v1': Notifier;
    'acme/none/v1': Notifier;
    'acme/billing/v1': never;
    'acme/lead/v1': never;
  }
}

function row(fields: Partial<ContractBindingRow> & Pick<ContractBindingRow, 'contract'>): ContractBindingRow {
  return {
    cardinality: 'one',
    runsOn: 'hub',
    provider: null,
    candidates: [],
    reason: 'no-candidate',
    definedBy: 'acme',
    slots: [],
    ...fields,
  };
}

const table: ContractBindingTable = {
  rows: [
    row({ contract: 'acme/notifier/v1', provider: 'acme-a', candidates: ['acme-a'], reason: 'only-candidate' }),
    row({ contract: 'acme/fallback/v1', reason: 'owner-fallback', fallback: 'core-notifier' }),
    row({ contract: 'acme/off/v1' }),
    row({ contract: 'acme/explicit/v1', candidates: ['acme-a'], reason: 'explicit-unbound' }),
    row({
      contract: 'acme/fabric/v1',
      cardinality: 'one-per-key',
      key: 'INFINIBAND',
      provider: 'acme-ufm',
      candidates: ['acme-ufm'],
      reason: 'bind',
      layer: '/etc/hydraos/hydraos.config.json',
    }),
    row({ contract: 'acme/fabric/v1', cardinality: 'one-per-key', key: 'ROCE' }),
    row({ contract: 'acme/sink/v1', cardinality: 'many', candidates: ['acme-a', 'acme-b'], reason: 'every-candidate' }),
    row({ contract: 'acme/solo/v1', cardinality: 'many', candidates: ['acme-a'], reason: 'every-candidate' }),
    row({ contract: 'acme/none/v1', cardinality: 'many', reason: 'every-candidate' }),
    row({ contract: 'acme/billing/v1', provider: 'acme-commerce', candidates: ['acme-commerce'], reason: 'only-candidate' }),
    row({
      contract: 'acme/lead/v1',
      runsOn: 'web',
      provider: 'acme-a',
      candidates: ['acme-a'],
      reason: 'only-candidate',
      slots: ['inventory-page-extras'],
    }),
  ],
  problems: [],
  configFile: undefined,
};

const definitions = contractDefinitionMap([{ id: 'acme/billing/v1', cardinality: 'one', runsOn: 'hub', presence: true }]);

function expected(contract: string, key?: string): ExpectedImplementation {
  return { contract, key, token: getContractToken(contract, key) };
}

function notifier(name: string): Notifier {
  return { notify: (message) => `${name}: ${message}` };
}

function attachedRegistry(): HostContractRegistry {
  const contracts = new HostContractRegistry(table, definitions);
  contracts.attach(
    'acme-a',
    [expected('acme/notifier/v1'), expected('acme/sink/v1'), expected('acme/solo/v1')],
    [notifier('a'), notifier('a'), notifier('a')],
  );
  contracts.attach('acme-b', [expected('acme/sink/v1')], [notifier('b')]);
  contracts.attach('acme-ufm', [expected('acme/fabric/v1', 'INFINIBAND')], [notifier('ufm')]);
  return contracts;
}

const choices: readonly (readonly [ContractId, string | null, Record<string, unknown>])[] = [
  ['acme/sink/v1', 'acme-b', { status: 'chosen', pluginId: 'acme-b' }],
  ['acme/sink/v1', 'acme-gone', { status: 'missing', pluginId: 'acme-gone' }],
  ['acme/solo/v1', null, { status: 'chosen', pluginId: 'acme-a' }],
  ['acme/none/v1', null, { status: 'off' }],
  ['acme/sink/v1', null, { status: 'required', candidates: ['acme-a', 'acme-b'] }],
];

describe('HostContractRegistry', () => {
  it('returns the implementation that holds a one contract', () => {
    expect(attachedRegistry().get('acme/notifier/v1')?.notify('up')).toBe('a: up');
  });

  it('returns undefined for an owner fallback and for a contract with no candidate', () => {
    const contracts = attachedRegistry();

    expect(contracts.get('acme/fallback/v1')).toBeUndefined();
    expect(contracts.get('acme/off/v1')).toBeUndefined();
  });

  it('throws when the bound provider has not attached', () => {
    expect(() => new HostContractRegistry(table, definitions).get('acme/notifier/v1')).toThrow(
      '"acme/notifier/v1" is bound to acme-a, and its implementation is not attached. Read contracts at call time, not in a constructor or factory',
    );
  });

  it('throws for an explicit contract that no bind entry names', () => {
    expect(() => attachedRegistry().get('acme/explicit/v1')).toThrow(
      '"acme/explicit/v1" has no bound provider (explicit-unbound): add a bind entry that names one',
    );
  });

  it('reads a one-per-key contract by key', () => {
    const contracts = attachedRegistry();

    expect(contracts.get('acme/fabric/v1', 'INFINIBAND')?.notify('link')).toBe('ufm: link');
    expect(contracts.get('acme/fabric/v1', 'ROCE')).toBeUndefined();
    expect(contracts.provider('acme/fabric/v1', 'INFINIBAND')).toBe('acme-ufm');
  });

  it('refuses a read method that does not fit the cardinality', () => {
    const contracts = attachedRegistry();

    expect(() => contracts.get('acme/sink/v1')).toThrow('"acme/sink/v1" is a many contract: use all');
    expect(() => contracts.all('acme/notifier/v1')).toThrow('"acme/notifier/v1" is a one contract: use get');
    expect(() => contracts.choose('acme/fabric/v1', null)).toThrow(
      '"acme/fabric/v1" is a one-per-key contract: use get',
    );
  });

  it('refuses every read of a presence contract except provider', () => {
    const contracts = attachedRegistry();

    expect(contracts.provider('acme/billing/v1')).toBe('acme-commerce');
    expect(() => contracts.get('acme/billing/v1')).toThrow('"acme/billing/v1" is a presence contract: use provider()');
  });

  it('lists every candidate of a many contract in plugin-id order and names no provider', () => {
    const contracts = attachedRegistry();

    expect(contracts.all('acme/sink/v1').map(({ pluginId, implementation }) => implementation.notify(pluginId))).toEqual(
      ['a: acme-a', 'b: acme-b'],
    );
    expect(contracts.provider('acme/sink/v1')).toBeUndefined();
  });

  it.each(choices)('chooses for %s with the stored value %s', (id, stored, result) => {
    expect(attachedRegistry().choose(id, stored)).toMatchObject(result);
  });

  it('returns the implementation of the plugin that a choice names', () => {
    const contracts = attachedRegistry();
    const stored = contracts.choose('acme/sink/v1', 'acme-b');
    const only = contracts.choose('acme/solo/v1', null);
    expect(stored.status === 'chosen' ? stored.implementation.notify('x') : stored.status).toBe('b: x');
    expect(only.status === 'chosen' ? only.implementation.notify('x') : only.status).toBe('a: x');
  });

  it('refuses a scoped read of an id that the plugin does not declare', () => {
    const scoped = attachedRegistry().scopedFor('acme-b', new Set(['acme/sink/v1']));

    expect(scoped.all('acme/sink/v1')).toHaveLength(2);
    expect(() => scoped.get('acme/notifier/v1')).toThrow(
      'plugin acme-b read "acme/notifier/v1", which it does not list under provides, requires or optional',
    );
  });

  it('fails attach when a plugin module has no provider for a contract it provides', () => {
    expect(() =>
      new HostContractRegistry(table, definitions).attach(
        'acme-ufm',
        [expected('acme/fabric/v1', 'INFINIBAND')],
        [undefined],
      ),
    ).toThrow(
      "plugin acme-ufm provides \"acme/fabric/v1\" key INFINIBAND, but its backend module has no provider for it. Add provideContract('acme/fabric/v1', <Class>, { key: 'INFINIBAND' }) to its providers",
    );
  });
});

describe('expectedImplementations', () => {
  it('expects each hub contract that the plugin is a candidate of, except a presence contract', () => {
    expect(expectedImplementations(table, definitions, 'acme-a').map(({ contract }) => contract)).toEqual([
      'acme/notifier/v1',
      'acme/explicit/v1',
      'acme/sink/v1',
      'acme/solo/v1',
    ]);
    expect(expectedImplementations(table, definitions, 'acme-commerce')).toEqual([]);
  });

  it('uses the keyed token of a one-per-key contract', () => {
    expect(expectedImplementations(table, definitions, 'acme-ufm')).toEqual([expected('acme/fabric/v1', 'INFINIBAND')]);
  });
});

describe('declaredContractIds', () => {
  it('collects the ids under provides, requires and optional', () => {
    const declared = declaredContractIds({
      provides: ['acme/notifier/v1', { contract: 'acme/fabric/v1', key: 'ROCE' }],
      requires: ['acme/sink/v1'],
      optional: ['acme/billing/v1'],
    });

    expect([...declared]).toEqual(['acme/notifier/v1', 'acme/fabric/v1', 'acme/sink/v1', 'acme/billing/v1']);
  });
});
