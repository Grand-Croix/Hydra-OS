import { describe, expect, it } from 'vitest';

import { BASELINE_LAYER_ORDER, type BaselineLayerId, BaselineLayerIdSchema } from '../../../contract';
import type { BaselineLayer } from '../baseline-layer';
import { FleetDocSchema, type FleetPort, FleetLayer } from '../fleet.layer';
import { HubDataLayer } from '../hub-data.layer';
import { type KnobPort, KnobsDocSchema, KnobsLayer } from '../knobs.layer';
import { BASELINE_LAYER_CLASSES, BASELINE_LAYER_DOCS, LAYER_MODULES, LAYER_PORT_PROVIDERS } from '../layer-classes';
import { PinsDocSchema, PinsLayer } from '../pins.layer';
import { TopologyLayer } from '../topology.layer';
import { type ZonePort, ZonesDocSchema, ZonesLayer } from '../zones.layer';

const knobPort: KnobPort = {
  tree: () => [],
  set: async () => undefined,
  ports: () => [],
  checkoutPath: () => '/home/dev/boss',
};
const fleetPort: FleetPort = {
  read: async () => [],
  write: async () => undefined,
  preview: async () => ({ fallbackFullRebuild: false, reason: null, dataLoss: false, etaSec: 0, items: [] }),
};
const zonePort: ZonePort = { read: async () => [], write: async () => undefined };

const layers: BaselineLayer[] = [
  new KnobsLayer(knobPort),
  new ZonesLayer(zonePort, fleetPort),
  new FleetLayer(fleetPort),
  new HubDataLayer(),
  new TopologyLayer(),
  new PinsLayer(knobPort),
];

describe('BASELINE_LAYER_DOCS', () => {
  it('holds one entry for each baseline layer id, each a document schema or the reason it has none', () => {
    expect(Object.keys(BASELINE_LAYER_DOCS).sort()).toEqual([...BASELINE_LAYER_ORDER].sort());
    for (const id of BASELINE_LAYER_ORDER) {
      const entry = BASELINE_LAYER_DOCS[id];
      expect(entry.schema === null ? entry.reason : entry.kind).not.toBe('');
    }
  });

  it('gives a layer a document schema exactly when the layer is available', () => {
    const withSchema = layers.map((layer) => [layer.id, BASELINE_LAYER_DOCS[layer.id].schema !== null]);
    expect(withSchema).toEqual(layers.map((layer) => [layer.id, layer.requires().ok]));
  });

  it('holds the schema object each layer parses its own document with', () => {
    const own: [BaselineLayerId, unknown][] = [
      ['knobs', KnobsDocSchema],
      ['zones', ZonesDocSchema],
      ['fleet', FleetDocSchema],
      ['pins', PinsDocSchema],
    ];
    for (const [id, schema] of own) expect(BASELINE_LAYER_DOCS[id].schema).toBe(schema);
  });
});

describe('LAYER_MODULES', () => {
  it('lists each layer Nest module once and never a layer class or a port provider', () => {
    const modules: readonly unknown[] = LAYER_MODULES;
    const providers: readonly unknown[] = [...BASELINE_LAYER_CLASSES, ...LAYER_PORT_PROVIDERS];
    expect(new Set(modules).size).toBe(modules.length);
    expect(modules.filter((m) => providers.includes(m))).toEqual([]);
  });
});

describe('BASELINE_LAYER_CLASSES', () => {
  it('holds exactly one class for each baseline layer id, with none extra and none missing', () => {
    const ids = BASELINE_LAYER_CLASSES.map((cls) => layers.find((layer) => layer instanceof cls)?.id);
    expect([...ids].sort()).toEqual([...BaselineLayerIdSchema.options].sort());
  });

  it('reports the hubData and topology stubs unavailable, so preflight blocks a bundle that needs them', async () => {
    const stubs: BaselineLayer[] = [new HubDataLayer(), new TopologyLayer()];
    const reports = await Promise.all(
      stubs.map(async (layer) => ({
        id: layer.id,
        requirement: layer.requires(),
        capture: await layer.capture({ markId: null, changeIds: [] }),
      })),
    );
    const unavailable = {
      requirement: { ok: false, reason: expect.stringContaining('not supported') },
      capture: { available: false, reason: expect.stringContaining('not supported'), doc: null, excluded: [] },
    };
    expect(reports).toEqual([
      { id: 'hubData', ...unavailable },
      { id: 'topology', ...unavailable },
    ]);
  });
});
