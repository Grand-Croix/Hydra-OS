import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../__test__/load-corpus';
import { classifyInterfaceType } from '../bridge-ip-resolution.service';

interface ClassifyVector {
  name: string;
  comment: string;
  input: string;
  expected: string;
}

interface ClassifyCorpus {
  version: string;
  rules: { known_types: string[] };
  vectors: ClassifyVector[];
}

const corpus = loadCorpus<ClassifyCorpus>({
  name: 'bridge-iface-classify-v1',
  sha256: '57c89ee57a526d5eb58820401ead8950018d875e2d01d173e6d88aeef7e21d0e',
  minVectors: { vectors: 20 },
});

const KNOWN_TYPES = ['container', 'other', 'physical'];
const PHYSICAL_PREFIXES = ['eth', 'ens', 'enp'];
const CONTAINER_PREFIXES = ['docker', 'br-'];

const UNKNOWN_NAMES = [
  '',
  'xyz',
  'lo',
  'wlan0',
  'bond0',
  'vlan42',
  'tun0',
  'tap0',
  'wg0',
  'gre0',
  'bridge0',
  'br0',
  'ETH0',
  'ENS3',
  'ENP0',
  'DOCKER0',
  '网卡0',
  '1eth0',
];

function startsWithAny(name: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => name.startsWith(prefix));
}

describe('bridge-iface-classify-v1 corpus — integrity', () => {
  it('vector names are unique', () => {
    const names = corpus.vectors.map((v) => v.name);

    expect(new Set(names).size).toBe(names.length);
  });

  it('vector inputs are unique', () => {
    const inputs = corpus.vectors.map((v) => v.input);

    expect(new Set(inputs).size).toBe(inputs.length);
  });

  it('rules.known_types is exactly physical, container, other', () => {
    expect([...corpus.rules.known_types].sort()).toEqual(KNOWN_TYPES);
  });

  it('the corpus exercises every label', () => {
    expect([...new Set(corpus.vectors.map((v) => v.expected))].sort()).toEqual(KNOWN_TYPES);
  });
});

describe('bridge-iface-classify-v1 corpus — classifyInterfaceType parity', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(classifyInterfaceType(vector.input), vector.comment).toBe(vector.expected);
  });

  it('always returns one of the three known labels', () => {
    for (const vector of corpus.vectors) {
      expect(KNOWN_TYPES, vector.name).toContain(classifyInterfaceType(vector.input));
    }
  });

  it.each(UNKNOWN_NAMES.map((name) => [name] as const))(
    '%s falls to other because matching is a case-sensitive prefix with br- needing the dash',
    (name) => {
      expect(classifyInterfaceType(name)).toBe('other');
    },
  );

  it('every label agrees with its name prefix', () => {
    for (const vector of corpus.vectors) {
      const physical = startsWithAny(vector.input, PHYSICAL_PREFIXES);
      const container = startsWithAny(vector.input, CONTAINER_PREFIXES);

      expect({ physical, container }, vector.name).toEqual({
        physical: vector.expected === 'physical',
        container: vector.expected === 'container',
      });
    }
  });
});
