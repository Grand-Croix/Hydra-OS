import { describe, expect, it } from 'vitest';

import { isRecord } from '@repo/utils';

import { loadCorpus } from '../../__test__/load-corpus';
import { subnetMatchEntries } from '../bridge-registry-reader';

interface RegistryMatchVector {
  name: string;
  client_ip: string;
  snapshot: [string, unknown][];
  expected: [string, string][];
  notes: string;
}

interface RegistryMatchCorpus {
  version: string;
  vectors: RegistryMatchVector[];
}

const corpus = loadCorpus<RegistryMatchCorpus>({
  name: 'bridge-registry-match-v1',
  sha256: '43722caa11a326d7a8205affd8f49d200d2356e18ac9ec5498297f9b920153c4',
  minVectors: { vectors: 25 },
});

const TS_DIVERGES = [
  'ipv4_slash_32_exact_match',
  'ipv4_default_route_matches_everything',
  'ipv4_broadcast_address_in_subnet',
  'ipv4_network_address_in_subnet',
  'ipv6_global_match',
  'ipv6_client_with_mixed_family_ifaces_picks_v6',
];

function byName(name: string): RegistryMatchVector {
  const vector = corpus.vectors.find((v) => v.name === name);
  if (vector === undefined) throw new Error(`missing vector: ${name}`);
  return vector;
}

function withIface(snapshot: [string, unknown][]): [string, unknown][] {
  return snapshot.map(([hostname, interfaces]) => [
    hostname,
    Array.isArray(interfaces)
      ? interfaces.map((e: unknown) => (isRecord(e) ? { ...e, iface: 'eth0' } : e))
      : interfaces,
  ]);
}

function matchWithIface(name: string, clientIp?: string): [string, string][] {
  const vector = byName(name);
  return subnetMatchEntries(withIface(vector.snapshot), clientIp ?? vector.client_ip);
}

describe('bridge-registry-match-v1 corpus', () => {
  it('every divergent name exists in the corpus', () => {
    const names = new Set(corpus.vectors.map((v) => v.name));

    expect(TS_DIVERGES.filter((name) => !names.has(name))).toEqual([]);
  });

  it.each(corpus.vectors.filter((v) => !TS_DIVERGES.includes(v.name)).map((v) => [v.name, v] as const))(
    '%s',
    (_name, vector) => {
      expect(subnetMatchEntries(vector.snapshot, vector.client_ip), vector.notes).toEqual(vector.expected);
    },
  );

  it.each(TS_DIVERGES.map((name) => [name, byName(name)] as const))(
    '%s yields no entry because the TS matcher only trusts client-facing, routable IPv4 interfaces',
    (_name, vector) => {
      expect(vector.expected).not.toEqual([]);
      expect(subnetMatchEntries(vector.snapshot, vector.client_ip)).toEqual([]);
    },
  );
});

describe('bridge-registry-match-v1 corpus — containment with a client-facing iface', () => {
  it('with an iface: a /32 matches only its own address', () => {
    expect(matchWithIface('ipv4_slash_32_exact_match')).toEqual(byName('ipv4_slash_32_exact_match').expected);
    expect(matchWithIface('ipv4_slash_32_exact_match', '10.1.1.2')).toEqual([]);
  });

  it('with an iface: a /32 does not match another host', () => {
    expect(matchWithIface('ipv4_slash_32_non_match')).toEqual([]);
    expect(byName('ipv4_slash_32_non_match').expected).toEqual([]);
  });

  it('with an iface: 0.0.0.0/0 matches every client', () => {
    expect(matchWithIface('ipv4_default_route_matches_everything')).toEqual(
      byName('ipv4_default_route_matches_everything').expected,
    );
  });

  it('with an iface: the broadcast address counts as in-subnet', () => {
    expect(matchWithIface('ipv4_broadcast_address_in_subnet')).toEqual(
      byName('ipv4_broadcast_address_in_subnet').expected,
    );
  });

  it('with an iface: the network address counts as in-subnet', () => {
    expect(matchWithIface('ipv4_network_address_in_subnet')).toEqual(byName('ipv4_network_address_in_subnet').expected);
  });
});
