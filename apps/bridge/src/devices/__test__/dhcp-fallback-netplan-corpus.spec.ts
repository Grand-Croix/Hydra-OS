import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { DeviceService, generateDhcpFallbackNetplan, type DeviceData } from '../device.service.js';

const CATEGORIES = ['zero_interfaces', 'single_interface', 'multi_interface', 'platform_variation'] as const;

type Category = (typeof CATEGORIES)[number];

interface DhcpFallbackVector {
  name: string;
  category: Category;
  platform_stamp: string;
  notes: string;
  device_data: DeviceData;
  expected_yaml: string;
}

interface DhcpFallbackCorpus {
  version: string;
  vector_counts: Record<Category | 'total', number>;
  vectors: DhcpFallbackVector[];
}

const corpus = loadCorpus<DhcpFallbackCorpus>({
  name: 'device-dhcp-fallback-netplan-v1',
  sha256: '53e5375b42d37e4a062b200060ce351c2200b1b7244726e4c94fcd35d501d89c',
  minVectors: { vectors: 20 },
});

const netplanShape = z
  .object({
    network: z
      .object({
        ethernets: z.record(z.unknown()),
        renderer: z.literal('networkd'),
        version: z.literal(2),
      })
      .strict(),
  })
  .strict();

const service = new DeviceService('dhcp-fallback-corpus', {
  cache: { hset: async () => 0 },
  atomFetcher: { getAtom: async () => null, readAtom: async () => null },
  getLiveNetplan: async () => null,
});

const cases = corpus.vectors.map((v) => [v.name, v] as const);

function vectorNamed(name: string): DhcpFallbackVector {
  const vector = corpus.vectors.find((v) => v.name === name);
  if (!vector) throw new Error(`vector ${name} missing from corpus`);
  return vector;
}

function ethernetNames(deviceData: DeviceData): string[] {
  return Object.keys(netplanShape.parse(parse(generateDhcpFallbackNetplan(deviceData))).network.ethernets);
}

describe('device-dhcp-fallback-netplan-v1 corpus integrity', () => {
  it('declares per-category counts that match the vectors', () => {
    for (const category of CATEGORIES) {
      expect(corpus.vectors.filter((v) => v.category === category).length, category).toBe(
        corpus.vector_counts[category],
      );
    }
    expect(corpus.vector_counts.total).toBe(corpus.vectors.length);
  });

  it('exercises every category at least once', () => {
    for (const category of CATEGORIES) {
      expect(
        corpus.vectors.some((v) => v.category === category),
        category,
      ).toBe(true);
    }
  });

  it('names every vector uniquely', () => {
    const names = corpus.vectors.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('device-dhcp-fallback-netplan-v1 parity', () => {
  it.each(cases)('generateDhcpFallbackNetplan: %s', (_name, vector) => {
    expect(generateDhcpFallbackNetplan(vector.device_data), vector.notes).toBe(vector.expected_yaml);
  });

  it.each(cases)('DeviceService passthrough: %s', (_name, vector) => {
    expect(service.generateDhcpFallbackNetplan(vector.device_data), vector.notes).toBe(vector.expected_yaml);
  });

  it.each(cases)('emits valid netplan for %s', (_name, vector) => {
    const doc = netplanShape.parse(parse(generateDhcpFallbackNetplan(vector.device_data)));
    const ethernets = Object.entries(doc.network.ethernets);
    expect(ethernets.length).toBeGreaterThanOrEqual(1);
    for (const [nicName, config] of ethernets) {
      expect(nicName).not.toBe('');
      expect(config, nicName).toStrictEqual({ dhcp4: true, dhcp6: true });
    }
  });
});

describe('device-dhcp-fallback-netplan-v1 properties', () => {
  it('falls back to eth0 and ens2 for every zero-interface device so a fresh host still tries dhcp', () => {
    const zero = corpus.vectors.filter((v) => v.category === 'zero_interfaces');
    expect(zero.length).toBeGreaterThan(0);
    for (const vector of zero) {
      expect(new Set(ethernetNames(vector.device_data)), vector.name).toStrictEqual(new Set(['eth0', 'ens2']));
    }
  });

  it('falls back when every interface is management-only', () => {
    const vector = vectorNamed('multi_all_mgmt_only_falls_back');
    expect(new Set(ethernetNames(vector.device_data))).toStrictEqual(new Set(['eth0', 'ens2']));
  });

  it('ignores platform role and tags', () => {
    const outputs = corpus.vectors
      .filter((v) => v.category === 'platform_variation')
      .map((v) => generateDhcpFallbackNetplan(v.device_data));
    expect(outputs.length).toBeGreaterThan(1);
    expect(new Set(outputs).size).toBe(1);
  });

  it('lists ethernets alphabetically regardless of input order', () => {
    const body = generateDhcpFallbackNetplan(vectorNamed('multi_all_non_mgmt_sorted').device_data);
    const enp2s0 = body.indexOf('enp2s0:');
    const eth0 = body.indexOf('eth0:');
    const eth1 = body.indexOf('eth1:');
    expect(enp2s0).toBeGreaterThanOrEqual(0);
    expect(enp2s0).toBeLessThan(eth0);
    expect(eth0).toBeLessThan(eth1);
  });

  it('orders ethernets renderer version as pyyaml does', () => {
    const body = generateDhcpFallbackNetplan(vectorNamed('single_eth0').device_data);
    const ethernets = body.indexOf('ethernets:');
    const renderer = body.indexOf('renderer:');
    const version = body.indexOf('version:');
    expect(ethernets).toBeGreaterThanOrEqual(0);
    expect(ethernets).toBeLessThan(renderer);
    expect(renderer).toBeLessThan(version);
  });

  it('throws a TypeError for interfaces null as iterating none does in python', () => {
    expect(() => generateDhcpFallbackNetplan({ interfaces: null })).toThrow(TypeError);
  });
});
