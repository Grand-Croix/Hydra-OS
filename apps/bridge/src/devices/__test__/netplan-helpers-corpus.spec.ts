import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus.js';
import { DeviceService, type DeviceData } from '../device.service.js';

interface DhcpFallbackVector {
  name: string;
  notes: string;
  device_data: DeviceData;
  expected_yaml: string;
}

interface NormalizeVector {
  name: string;
  notes: string;
  input: string;
  expected: string | null;
}

interface MacVector {
  name: string;
  notes: string;
  mac: string;
  expected_valid: boolean;
}

interface NetplanHelpersCorpus {
  version: string;
  vector_counts: { dhcp_fallback: number; normalize_netplan_yaml: number; is_valid_mac: number };
  dhcp_fallback_vectors: DhcpFallbackVector[];
  normalize_vectors: NormalizeVector[];
  mac_vectors: MacVector[];
}

const corpus = loadCorpus<NetplanHelpersCorpus>({
  name: 'device-netplan-helpers-v1',
  sha256: '917e00608608dce279f68952bccd0a87163eefcb72ffa68a31e2eeba8a186302',
  minVectors: { dhcp_fallback_vectors: 10, normalize_vectors: 15, mac_vectors: 15 },
});

const service = new DeviceService('netplan-helpers-corpus', {
  cache: { hset: async () => 0 },
  atomFetcher: { getAtom: async () => null, readAtom: async () => null },
  getLiveNetplan: async () => null,
});

describe('device-netplan-helpers-v1 corpus integrity', () => {
  it('declares section counts that match the vectors', () => {
    expect(corpus.dhcp_fallback_vectors.length).toBe(corpus.vector_counts.dhcp_fallback);
    expect(corpus.normalize_vectors.length).toBe(corpus.vector_counts.normalize_netplan_yaml);
    expect(corpus.mac_vectors.length).toBe(corpus.vector_counts.is_valid_mac);
  });
});

describe('device-netplan-helpers-v1 parity', () => {
  it.each(corpus.dhcp_fallback_vectors.map((v) => [v.name, v] as const))('dhcp fallback: %s', (_name, vector) => {
    expect(service.generateDhcpFallbackNetplan(vector.device_data), vector.notes).toBe(vector.expected_yaml);
  });

  it.each(corpus.normalize_vectors.map((v) => [v.name, v] as const))('normalize: %s', (_name, vector) => {
    expect(service.normalizeNetplanYaml(vector.input), vector.notes).toBe(vector.expected);
  });

  it.each(corpus.mac_vectors.map((v) => [v.name, v] as const))('mac: %s', (_name, vector) => {
    expect(service.isValidMac(vector.mac), vector.notes).toBe(vector.expected_valid);
  });
});
