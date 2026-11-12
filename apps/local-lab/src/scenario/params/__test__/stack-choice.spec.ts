import { afterEach, describe, expect, it, vi } from 'vitest';

import { ParamsDocSchema, type StackChoiceSourceId } from '../../../contract';
import { resolveRoster } from '../../../fleet/fleet-roster';
import { seededNodeChoices } from '../sources/fleet-nodes.source';
import { StackChoiceService, type ChoiceItem, type StackChoiceSource } from '../stack-choice';

const source = (id: StackChoiceSourceId, values: (string | number)[], available = true): StackChoiceSource => ({
  id,
  available: () => available,
  list: async () => values.map((value) => ({ value, label: String(value) })),
});

const doc = ParamsDocSchema.parse({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  properties: {
    node: { type: 'integer', 'x-stackChoice': { source: 'fleet.nodes' } },
    oses: { type: 'array', items: { type: 'string' }, 'x-stackChoice': { source: 'os.catalog', multi: true } },
    layers: { type: 'object', 'x-stackChoice': { source: 'layers' } },
  },
});

describe('StackChoiceService', () => {
  const service = new StackChoiceService([
    source('fleet.nodes', [0, 1]),
    source('os.catalog', ['ubuntu-24.04', 'debian-12']),
    source('layers', []),
    source('topology.nodes', [], false),
  ]);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes values that the sources list', async () => {
    await expect(service.check(doc, { node: 1, oses: ['debian-12'], layers: { gpuDriver: 'x' } })).resolves.toEqual({
      problems: [],
      unavailableSources: [],
    });
  });

  it('never lists layers or disk-layouts when it checks a value', async () => {
    const listed: StackChoiceSourceId[] = [];
    const spy = (id: StackChoiceSourceId): StackChoiceSource => ({
      id,
      available: () => true,
      list: async () => {
        listed.push(id);
        return [];
      },
    });
    const structuredDoc = ParamsDocSchema.parse({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        layers: { type: 'object', 'x-stackChoice': { source: 'layers' } },
        disks: { type: 'object', 'x-stackChoice': { source: 'disk-layouts' } },
      },
    });
    const structured = new StackChoiceService([spy('layers'), spy('disk-layouts')]);
    await expect(
      structured.check(structuredDoc, { layers: { gpuDriver: 'x' }, disks: { layout: 'raid1' } }),
    ).resolves.toEqual({ problems: [], unavailableSources: [] });
    expect(listed).toEqual([]);
  });

  it('reports a value that no source lists', async () => {
    await expect(service.check(doc, { node: 7, oses: ['arch'] })).resolves.toEqual({
      problems: [
        { path: '/node', message: '7 is not in fleet.nodes' },
        { path: '/oses', message: 'arch is not in os.catalog' },
      ],
      unavailableSources: [],
    });
  });

  it('reports a source that does not answer within the bound once as unavailable and still checks the others', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
    let calls = 0;
    const hanging: StackChoiceSource = {
      id: 'fleet.nodes',
      available: () => true,
      list: () => {
        calls += 1;
        return new Promise<ChoiceItem[]>(() => undefined);
      },
    };
    const twoNodesDoc = ParamsDocSchema.parse({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        node: { type: 'integer', 'x-stackChoice': { source: 'fleet.nodes' } },
        peer: { type: 'integer', 'x-stackChoice': { source: 'fleet.nodes' } },
        oses: { type: 'array', items: { type: 'string' }, 'x-stackChoice': { source: 'os.catalog', multi: true } },
      },
    });
    const bounded = new StackChoiceService([hanging, source('os.catalog', ['debian-12'])]);
    await expect(bounded.check(twoNodesDoc, { node: 1, peer: 2, oses: ['arch'] })).resolves.toEqual({
      problems: [{ path: '/oses', message: 'arch is not in os.catalog' }],
      unavailableSources: ['fleet.nodes'],
    });
    expect(calls).toBe(1);
  }, 1_000);

  it('reports a stub source as unavailable', () => {
    expect(service.available('topology.nodes')).toBe(false);
    expect(service.available('netris.versions')).toBe(false);
  });

  it('rejects a value it cannot check against an unavailable source instead of passing it unchecked', async () => {
    const stubs: StackChoiceSourceId[] = ['topology.nodes', 'netris.versions'];
    for (const stub of stubs) {
      const stubDoc = ParamsDocSchema.parse({
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: { pick: { type: 'string', 'x-stackChoice': { source: stub } } },
      });
      await expect(service.check(stubDoc, { pick: 'leaf1' })).rejects.toThrow(
        `the stack-choice source '${stub}' is not available`,
      );
      await expect(service.check(stubDoc, {})).resolves.toEqual({ problems: [], unavailableSources: [] });
    }
  });

  it('passes the bundle baseline to a source that reads one', async () => {
    const seen: unknown[] = [];
    const topology: StackChoiceSource = {
      id: 'topology.nodes',
      available: () => true,
      list: async (query) => {
        seen.push(query.baseline);
        return [{ value: 'leaf1', label: 'leaf1' }];
      },
    };
    const withTopology = new StackChoiceService([topology]);
    const topoDoc = ParamsDocSchema.parse({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: { node: { type: 'string', 'x-stackChoice': { source: 'topology.nodes' } } },
    });
    await expect(withTopology.check(topoDoc, { node: 'leaf1' }, { topology: { nodes: ['leaf1'] } })).resolves.toEqual({
      problems: [],
      unavailableSources: [],
    });
    expect(seen).toEqual([{ nodes: ['leaf1'] }]);
  });
});

describe('seededNodeChoices', () => {
  it('keeps roster indexes and leaves dormant nodes out', () => {
    const roster = resolveRoster({
      vmNodes: () => [
        { name: 'cpu-1', seed: 'server', data_mac: '52:54:00:da:00:01' },
        { name: 'disc-1', seed: 'none', data_mac: '52:54:00:da:00:02' },
        { name: 'cpu-2', seed: 'server', data_mac: '52:54:00:da:00:03' },
      ],
      baremetalNodes: () => [],
    });

    expect(seededNodeChoices(roster)).toEqual([
      { value: 0, label: 'cpu-1' },
      { value: 2, label: 'cpu-2' },
    ]);
  });
});
