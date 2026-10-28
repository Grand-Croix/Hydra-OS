import { describe, expect, it } from 'vitest';

import { ipInCidr, isNetworkAddress, isValidIpv4Cidr } from '@repo/utils';

import { loadCorpus } from '../../__test__/load-corpus';
import { BridgeIpResolutionService, type NetworkInterface } from '../bridge-ip-resolution.service';
import { extractStaticAddresses, netplanAddressExtractor } from '../netplan-extract-addresses';

interface ExtractVector {
  name: string;
  input_yaml: unknown;
  expected_addresses: string[];
  expected_packed_ints: number[];
  expected_memberships: string[][];
  raises: boolean;
  exception?: string;
  notes: string;
}

interface ExtractCorpus {
  version: string;
  shape: { candidate_networks_for_membership: string[] };
  vectors_count: number;
  vectors: ExtractVector[];
}

const corpus = loadCorpus<ExtractCorpus>({
  name: 'netplan-extract-addresses-v1',
  sha256: '0892b7f070adeb313ab1004278d85033b20f88a9ac15e3f8cfaa605ca610b838',
  minVectors: { vectors: 20 },
});

const THROWS_TYPE_ERROR = [
  'network_value_is_string_raises',
  'network_value_is_null_raises',
  'ethernets_value_is_string_raises',
];

const DHCP_ONLY_NETPLAN = `
network:
  version: 2
  ethernets:
    eno1:
      dhcp4: true
`;

const BRIDGE_INTERFACES: NetworkInterface[] = [
  {
    name: 'eth0',
    ip: '10.10.0.1',
    netmask: '255.255.255.0',
    prefix: 24,
    network: '10.10.0.0/24',
    isPrimary: true,
    interfaceType: 'physical',
  },
  {
    name: 'eth1',
    ip: '10.0.0.1',
    netmask: '255.255.255.0',
    prefix: 24,
    network: '10.0.0.0/24',
    isPrimary: false,
    interfaceType: 'physical',
  },
];

const candidates = corpus.shape.candidate_networks_for_membership;
const parityRows = corpus.vectors.filter((v) => !v.raises).map((v) => [v.name, v] as const);

function byName(name: string): ExtractVector {
  const vector = corpus.vectors.find((v) => v.name === name);
  if (vector === undefined) throw new Error(`missing vector: ${name}`);
  return vector;
}

function makeService(): BridgeIpResolutionService {
  return new BridgeIpResolutionService({
    jobId: 'test-job',
    netplanAddressExtractor,
    interfaceDiscovery: () => BRIDGE_INTERFACES,
    egressSourceIpFn: async () => null,
  });
}

describe('netplan-extract-addresses-v1 corpus — integrity', () => {
  it('vectors_count equals the number of vectors', () => {
    expect(corpus.vectors_count).toBe(corpus.vectors.length);
  });

  it('carries at least 4 candidate networks, each a valid IPv4 CIDR', () => {
    expect(candidates.length).toBeGreaterThanOrEqual(4);
    for (const network of candidates) {
      expect(isValidIpv4Cidr(network) && isNetworkAddress(network), network).toBe(true);
    }
  });

  it('every vector records addresses, packed ints, memberships and raises', () => {
    for (const vector of corpus.vectors) {
      expect(vector, vector.name).toHaveProperty('expected_addresses');
      expect(vector, vector.name).toHaveProperty('expected_packed_ints');
      expect(vector, vector.name).toHaveProperty('expected_memberships');
      expect(vector, vector.name).toHaveProperty('raises');
    }
  });
});

describe('netplan-extract-addresses-v1 corpus — extractStaticAddresses parity', () => {
  it.each(parityRows)('addresses: %s', (_name, vector) => {
    expect(
      extractStaticAddresses(vector.input_yaml).map((a) => a.ip),
      vector.notes,
    ).toEqual(vector.expected_addresses);
  });

  it.each(parityRows)('packed ints: %s', (_name, vector) => {
    expect(
      extractStaticAddresses(vector.input_yaml).map((a) => a.packedInt),
      vector.notes,
    ).toEqual(vector.expected_packed_ints);
  });

  it.each(parityRows)('memberships: %s', (_name, vector) => {
    const memberships = extractStaticAddresses(vector.input_yaml).map((a) =>
      candidates.filter((network) => ipInCidr(a.ip, network)),
    );

    expect(memberships, vector.notes).toEqual(vector.expected_memberships);
  });
});

describe('netplan-extract-addresses-v1 corpus — crashing vectors', () => {
  it('the raising set is exactly the corpus vectors marked raises', () => {
    const raising = corpus.vectors.filter((v) => v.raises);

    expect(raising.map((v) => v.name).sort()).toEqual([...THROWS_TYPE_ERROR].sort());
    expect(raising.every((v) => v.exception === 'AttributeError')).toBe(true);
  });

  it.each(THROWS_TYPE_ERROR.map((name) => [name] as const))(
    '%s throws a TypeError where Python raises AttributeError',
    (name) => {
      expect(() => extractStaticAddresses(byName(name).input_yaml)).toThrow(TypeError);
    },
  );

  it.each(THROWS_TYPE_ERROR.map((name) => [name] as const))(
    '%s degrades to the no-address fallback in resolveBridgeIpForDevice',
    async (name) => {
      const netplan = byName(name).input_yaml;
      if (typeof netplan !== 'string') throw new Error(`${name}: input_yaml is not a string`);
      const service = makeService();

      expect(await service.resolveBridgeIpForDevice(netplan)).toEqual(
        await service.resolveBridgeIpForDevice(DHCP_ONLY_NETPLAN),
      );
    },
  );
});

describe('netplan-extract-addresses-v1 corpus — documented behaviors', () => {
  it('drops IPv6 and keeps the IPv4 address', () => {
    expect(byName('ipv6_filtered_out').expected_addresses).toEqual(['10.0.0.5']);
    expect(extractStaticAddresses(byName('ipv6_filtered_out').input_yaml).map((a) => a.ip)).toEqual(['10.0.0.5']);
  });

  it('an IPv6-only interface yields no addresses', () => {
    expect(byName('ipv6_only_returns_empty').expected_addresses).toEqual([]);
    expect(extractStaticAddresses(byName('ipv6_only_returns_empty').input_yaml)).toEqual([]);
  });

  it('keeps duplicate addresses because callers iterate in order', () => {
    expect(byName('duplicate_addresses_no_dedup').expected_addresses).toHaveLength(3);
    expect(extractStaticAddresses(byName('duplicate_addresses_no_dedup').input_yaml)).toHaveLength(3);
  });

  it('a YAML integer address becomes 0.0.48.57 with packed int 12345', () => {
    const vector = byName('integer_address_packed_int');

    expect(vector.expected_addresses).toEqual(['0.0.48.57']);
    expect(vector.expected_packed_ints).toEqual([12345]);
    expect(extractStaticAddresses(vector.input_yaml)).toEqual([{ ip: '0.0.48.57', packedInt: 12345 }]);
  });

  it('10.0.0.5 is a member of 10.0.0.0/24 and 10.0.0.0/16 only', () => {
    expect(byName('single_ethernet_one_address').expected_memberships).toEqual([['10.0.0.0/24', '10.0.0.0/16']]);
  });
});
