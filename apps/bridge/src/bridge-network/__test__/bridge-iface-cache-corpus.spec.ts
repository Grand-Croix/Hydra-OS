import { describe, expect, it } from 'vitest';

import { intToIpv4, isRecord, parseCidr } from '@repo/utils';

import { loadCorpus } from '../../__test__/load-corpus';
import { deserializeInterfaces, type NetworkInterface, serializeInterfaces } from '../bridge-ip-resolution.service';

interface WireInterface {
  name: string;
  ip: string;
  network: string;
  is_primary: boolean;
  interface_type: string;
}

interface IfaceCacheVector {
  name: string;
  input: { interfaces: WireInterface[] };
  expected: { serialized: string; deserialized: WireInterface[] };
  source?: string;
}

interface IfaceCacheCorpus {
  version: string;
  vectors_count: number;
  vectors: IfaceCacheVector[];
}

const corpus = loadCorpus<IfaceCacheCorpus>({
  name: 'bridge-iface-cache-v1',
  sha256: '0def0f979db2ea1d27eb0afddeb022a8c9c7147df5195bb4123f0a1c6acb2e2b',
  minVectors: { vectors: 35 },
});

const WIRE_KEYS = ['interface_type', 'ip', 'is_primary', 'name', 'network'];

function toInterface(entry: WireInterface): NetworkInterface {
  const cidr = parseCidr(entry.network);
  if (cidr === null) throw new Error(`corpus network is not a CIDR: ${entry.network}`);
  const mask = cidr.prefix === 0 ? 0 : (0xffffffff << (32 - cidr.prefix)) >>> 0;
  return {
    name: entry.name,
    ip: entry.ip,
    netmask: intToIpv4(mask),
    prefix: cidr.prefix,
    network: entry.network,
    isPrimary: entry.is_primary,
    interfaceType: entry.interface_type,
  };
}

function toWire(iface: NetworkInterface): WireInterface {
  return {
    name: iface.name,
    ip: iface.ip,
    network: iface.network,
    is_primary: iface.isPrimary,
    interface_type: iface.interfaceType,
  };
}

function byName(name: string): IfaceCacheVector {
  const vector = corpus.vectors.find((v) => v.name === name);
  if (vector === undefined) throw new Error(`missing vector: ${name}`);
  return vector;
}

function deserializeVector(name: string): NetworkInterface[] {
  return deserializeInterfaces(byName(name).expected.serialized);
}

const rows = corpus.vectors.map((v) => [v.name, v] as const);

describe('bridge-iface-cache-v1 corpus — integrity', () => {
  it('vectors_count equals the number of vectors', () => {
    expect(corpus.vectors_count).toBe(corpus.vectors.length);
  });

  it('every vector carries the five-field input and a serialized/deserialized expectation', () => {
    for (const vector of corpus.vectors) {
      expect(Object.keys(vector.expected).sort(), vector.name).toEqual(['deserialized', 'serialized']);
      expect(typeof vector.expected.serialized, vector.name).toBe('string');
      expect(Array.isArray(vector.expected.deserialized), vector.name).toBe(true);
      for (const entry of vector.input.interfaces) {
        expect(Object.keys(entry).sort(), vector.name).toEqual(WIRE_KEYS);
      }
    }
  });

  it('vector names are unique', () => {
    const names = corpus.vectors.map((v) => v.name);

    expect(new Set(names).size).toBe(names.length);
  });
});

describe('bridge-iface-cache-v1 corpus — serialize parity', () => {
  it.each(rows)('serialize: %s', (_name, vector) => {
    expect(serializeInterfaces(vector.input.interfaces.map(toInterface))).toBe(vector.expected.serialized);
  });

  it('every serialized blob is a JSON list of objects with exactly the five wire keys', () => {
    for (const vector of corpus.vectors) {
      const parsed: unknown = JSON.parse(vector.expected.serialized);

      expect(Array.isArray(parsed), vector.name).toBe(true);
      const entries: unknown[] = Array.isArray(parsed) ? parsed : [];
      for (const entry of entries) {
        expect(isRecord(entry), vector.name).toBe(true);
        expect(Object.keys(isRecord(entry) ? entry : {}).sort(), vector.name).toEqual(WIRE_KEYS);
      }
    }
  });

  it('an empty interface list serializes to []', () => {
    expect(byName('edge_empty_list').expected.serialized).toBe('[]');
    expect(serializeInterfaces([])).toBe('[]');
  });
});

describe('bridge-iface-cache-v1 corpus — deserialize parity', () => {
  it.each(rows)('deserialize: %s', (_name, vector) => {
    expect(deserializeInterfaces(vector.expected.serialized).map(toWire)).toEqual(vector.expected.deserialized);
  });

  it('deserialized entries carry a boolean isPrimary and a prefix and netmask derived from network', () => {
    for (const vector of corpus.vectors) {
      for (const iface of deserializeInterfaces(vector.expected.serialized)) {
        expect(typeof iface.isPrimary, vector.name).toBe('boolean');
        expect(iface, vector.name).toEqual(toInterface(toWire(iface)));
      }
    }
  });

  it('[] deserializes to an empty list', () => {
    expect(deserializeInterfaces('[]')).toEqual([]);
  });
});

describe('bridge-iface-cache-v1 corpus — round trip', () => {
  it.each(rows)('round trip: %s', (_name, vector) => {
    const input = vector.input.interfaces.map(toInterface);

    expect(deserializeInterfaces(serializeInterfaces(input))).toEqual(input);
  });

  it.each(rows)('re-serialize: %s', (_name, vector) => {
    const blob = vector.expected.serialized;

    expect(serializeInterfaces(deserializeInterfaces(blob))).toBe(blob);
  });

  it('round trip keeps list order because the primary lookup takes the first is_primary entry', () => {
    for (const vector of corpus.vectors) {
      const input = vector.input.interfaces.map(toInterface);
      const roundTripped = deserializeInterfaces(serializeInterfaces(input));

      expect(
        roundTripped.map((i) => [i.name, i.ip]),
        vector.name,
      ).toEqual(input.map((i) => [i.name, i.ip]));
    }
  });
});

describe('bridge-iface-cache-v1 corpus — documented edge shapes', () => {
  it('edge_empty_list is present with no interfaces', () => {
    const vector = byName('edge_empty_list');

    expect(vector.input.interfaces).toEqual([]);
    expect(vector.expected.serialized).toBe('[]');
  });

  it.each(['physical', 'container', 'other', 'unknown'])(
    'each of physical, container, other and unknown has a single-entry vector: %s',
    (interfaceType) => {
      expect(byName(`edge_single_${interfaceType}`).input.interfaces[0]?.interface_type).toBe(interfaceType);
    },
  );

  it('a /32 host route survives as 10.50.0.5/32', () => {
    expect(byName('edge_slash_32_host_route').expected.deserialized[0]?.network).toBe('10.50.0.5/32');
    expect(deserializeVector('edge_slash_32_host_route')[0]?.network).toBe('10.50.0.5/32');
  });

  it('a /31 point-to-point survives as 10.60.0.0/31', () => {
    expect(byName('edge_slash_31_p2p').expected.deserialized[0]?.network).toBe('10.60.0.0/31');
    expect(deserializeVector('edge_slash_31_p2p')[0]?.network).toBe('10.60.0.0/31');
  });

  it('an eth0.100@eth0 name round-trips unchanged', () => {
    expect(deserializeVector('edge_vlan_at_parent_name')[0]?.name).toBe('eth0.100@eth0');
  });

  it('the cache never invents a primary when none was written', () => {
    const interfaces = deserializeVector('edge_no_primary');

    expect(interfaces.length).toBeGreaterThan(0);
    expect(interfaces.every((i) => !i.isPrimary)).toBe(true);
  });

  it('the cache never collapses two primaries to one', () => {
    expect(deserializeVector('edge_multiple_primary').filter((i) => i.isPrimary)).toHaveLength(2);
  });

  it('an empty interface name is preserved', () => {
    expect(deserializeVector('edge_empty_name')[0]?.name).toBe('');
  });

  it('a 50-entry list keeps count, order and only the first primary', () => {
    const interfaces = deserializeVector('edge_large_list_50');

    expect(interfaces).toHaveLength(50);
    expect(interfaces[0]?.name).toBe('eth0');
    expect(interfaces.at(-1)?.name).toBe('eth49');
    expect(interfaces[0]?.isPrimary).toBe(true);
    expect(interfaces.slice(1).every((i) => !i.isPrimary)).toBe(true);
  });

  it('every real_* vector points back to its ip-addr-show source', () => {
    const real = corpus.vectors.filter((v) => v.name.startsWith('real_'));

    expect(real.length).toBeGreaterThan(0);
    for (const vector of real) {
      expect(vector.source, vector.name).toMatch(/^ip-addr-show-parse-v1\.json::/);
    }
  });
});

describe('interface cache reader hardening', () => {
  it('reads a legacy blob that still carries netmask and prefix so a rolling upgrade keeps its cache', () => {
    const legacy =
      '[{"name": "eth0", "ip": "10.0.0.5", "netmask": "255.255.255.0", "prefix": 24, "network": "10.0.0.0/24", "is_primary": true, "interface_type": "physical"}]';

    expect(deserializeInterfaces(legacy)).toEqual([
      {
        name: 'eth0',
        ip: '10.0.0.5',
        netmask: '255.255.255.0',
        prefix: 24,
        network: '10.0.0.0/24',
        isPrimary: true,
        interfaceType: 'physical',
      },
    ]);
  });

  it('rejects a payload that is not a list', () => {
    expect(() => deserializeInterfaces('{"name": "eth0"}')).toThrow('interface cache payload is not a list');
  });

  it('rejects an entry that is not an object', () => {
    expect(() => deserializeInterfaces('["eth0"]')).toThrow('interface cache entry is not an object');
  });

  it('rejects an entry missing a wire field', () => {
    expect(() =>
      deserializeInterfaces('[{"name": "eth0", "ip": "10.0.0.5", "is_primary": true, "interface_type": "physical"}]'),
    ).toThrow('interface cache entry has invalid fields');
  });

  it('rejects an entry with a non-boolean is_primary', () => {
    expect(() =>
      deserializeInterfaces(
        '[{"name": "eth0", "ip": "10.0.0.5", "network": "10.0.0.0/24", "is_primary": 1, "interface_type": "physical"}]',
      ),
    ).toThrow('interface cache entry has invalid fields');
  });

  it('rejects a network with host bits set, as Python IPv4Network does', () => {
    expect(() =>
      deserializeInterfaces(
        '[{"name": "eth0", "ip": "10.0.0.5", "network": "10.0.0.5/24", "is_primary": true, "interface_type": "physical"}]',
      ),
    ).toThrow('interface cache entry has invalid fields');
  });

  it('rejects a network that is not an IPv4 CIDR', () => {
    expect(() =>
      deserializeInterfaces(
        '[{"name": "eth0", "ip": "10.0.0.5", "network": "fd00::/64", "is_primary": true, "interface_type": "physical"}]',
      ),
    ).toThrow('interface cache entry has invalid fields');
  });
});
