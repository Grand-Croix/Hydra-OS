import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

import { NETPLAN_SECTION_KEYS, netplanDefinesInterfaces, splitNetplanByProtectedInterface } from '../netplan';

type Mapping = Record<string, unknown>;

function network(yaml: string): Mapping {
  const root = load(yaml) as Mapping;
  return root.network as Mapping;
}

function namesIn(yaml: string, section: string): string[] {
  const net = yaml === '' ? {} : network(yaml);
  const sec = net[section] as Mapping | undefined;
  return sec === undefined ? [] : Object.keys(sec);
}

// A + B must be a partition of the input: same entries per section, byte-equal values.
function expectPartition(input: string, a: string, b: string): void {
  const inNet = network(input);
  const aNet = network(a);
  const bNet = b === '' ? {} : network(b);
  for (const key of NETPLAN_SECTION_KEYS) {
    const inSec = (inNet[key] as Mapping | undefined) ?? {};
    const aSec = (aNet[key] as Mapping | undefined) ?? {};
    const bSec = (bNet[key] as Mapping | undefined) ?? {};
    expect([...Object.keys(aSec), ...Object.keys(bSec)].sort()).toEqual(Object.keys(inSec).sort());
    for (const [name, entry] of Object.entries(inSec)) {
      expect(aSec[name] ?? bSec[name]).toEqual(entry);
      expect(name in aSec && name in bSec).toBe(false);
    }
  }
  expect(aNet.version).toEqual(inNet.version);
  expect(aNet.renderer).toEqual(inNet.renderer);
  if (b !== '') {
    expect(bNet.version).toEqual(inNet.version);
    expect(bNet.renderer).toEqual(inNet.renderer);
  }
}

// Shape of the hub's default network render: tagged VLANs on two uplinks,
// routes/nameservers/routing-policy riding the VLAN entries, version/renderer
// trailing (as the hub emits them).
const DEFAULT_FAMILY = `network:
  ethernets:
    eno1:
      match:
        macaddress: 02:00:00:00:00:01
      dhcp4: true
      optional: true
    eno2:
      match:
        macaddress: 02:00:00:00:00:02
      dhcp4: false
      optional: false
    eno8:
      match:
        macaddress: 02:00:00:00:00:08
      dhcp4: false
      optional: false
  vlans:
    eno2.200:
      id: 200
      link: eno2
      dhcp4: false
      addresses:
        - 10.128.4.2/24
      routes:
        - to: 0.0.0.0/0
          via: 10.128.4.1
          metric: 600
        - to: 10.128.4.0/24
          scope: link
          table: 200
      nameservers:
        addresses:
          - 1.1.1.1
      routing-policy:
        - from: 10.128.4.2/32
          table: 200
    eno8.300:
      id: 300
      link: eno8
      dhcp4: false
      addresses:
        - 100.64.0.2/25
      routes:
        - to: 0.0.0.0/0
          via: 100.64.0.1
          metric: 50
      nameservers:
        addresses:
          - 1.1.1.1
          - 8.8.8.8
  renderer: networkd
  version: 2
`;

// Legacy sans-VRF template shape: deep irregular indentation and YAML 1.1 booleans.
const SANS_VRF_10_SPACE = `network:
          version: 2
          renderer: networkd
          ethernets:
                    eno1:
                              dhcp4: no
                              addresses:
                                        - 203.0.113.10/24
                              routes:
                                        - to: 0.0.0.0/0
                                          via: 203.0.113.1
                              nameservers:
                                        addresses:
                                                  - 1.1.1.1
                    eno2:
                              dhcp4: no
                              addresses:
                                        - 10.10.0.10/24
`;

const BONDED = `network:
  bonds:
    bond0:
      interfaces:
        - eno7
        - eno8
      parameters:
        mode: 802.3ad
        lacp-rate: fast
      dhcp4: false
      addresses:
        - 10.128.0.2/24
      routes:
        - to: 0.0.0.0/0
          via: 10.128.0.1
          metric: 600
  ethernets:
    eno1:
      dhcp4: true
    eno7:
      match:
        macaddress: 02:00:00:00:00:07
      dhcp4: false
    eno8:
      match:
        macaddress: 02:00:00:00:00:08
      dhcp4: false
  vlans:
    bond0.121:
      id: 121
      link: bond0
      addresses:
        - 10.128.1.2/24
    eno1.5:
      id: 5
      link: eno1
      dhcp4: true
  renderer: networkd
  version: 2
`;

describe('splitNetplanByProtectedInterface', () => {
  it('default family: B gets the protected uplink and its VLAN, A keeps the rest', () => {
    const { a, b, protectedInBond } = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8');
    expect(protectedInBond).toBe(false);
    expect(namesIn(b, 'ethernets')).toEqual(['eno8']);
    expect(namesIn(b, 'vlans')).toEqual(['eno8.300']);
    expect(namesIn(a, 'ethernets')).toEqual(['eno1', 'eno2']);
    expect(namesIn(a, 'vlans')).toEqual(['eno2.200']);
    expectPartition(DEFAULT_FAMILY, a, b);
  });

  it('default family: routes, addresses and nameservers travel with the entry that carries them', () => {
    const { a, b } = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8');
    const bVlan = (network(b).vlans as Mapping)['eno8.300'] as Mapping;
    expect(bVlan.addresses).toEqual(['100.64.0.2/25']);
    expect(bVlan.routes).toEqual([{ to: '0.0.0.0/0', via: '100.64.0.1', metric: 50 }]);
    expect(bVlan.nameservers).toEqual({ addresses: ['1.1.1.1', '8.8.8.8'] });
    const aVlan = (network(a).vlans as Mapping)['eno2.200'] as Mapping;
    expect(aVlan['routing-policy']).toEqual([{ from: '10.128.4.2/32', table: 200 }]);
    expect(a).not.toContain('100.64.0');
    expect(b).not.toContain('10.128.4');
  });

  it('default family: the protected interface may be named by its VLAN (the route-get device)', () => {
    const { a, b } = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8.300');
    expect(namesIn(b, 'ethernets')).toEqual(['eno8']);
    expect(namesIn(b, 'vlans')).toEqual(['eno8.300']);
    expectPartition(DEFAULT_FAMILY, a, b);
  });

  it('emits version and renderer first and the sections in a fixed order in both files', () => {
    const { a, b } = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8');
    for (const doc of [a, b]) {
      expect(Object.keys(network(doc))).toEqual(['version', 'renderer', 'ethernets', 'vlans']);
      expect(doc.startsWith('network:\n  version: 2\n  renderer: networkd\n')).toBe(true);
    }
  });

  it('is deterministic across repeated calls', () => {
    const first = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8');
    const second = splitNetplanByProtectedInterface(DEFAULT_FAMILY, 'eno8');
    expect(second).toEqual(first);
  });

  it('sans-vrf shape with 10-space indentation: parses, splits, and re-indents to 2 spaces', () => {
    const { a, b, protectedInBond } = splitNetplanByProtectedInterface(SANS_VRF_10_SPACE, 'eno1');
    expect(protectedInBond).toBe(false);
    expect(namesIn(b, 'ethernets')).toEqual(['eno1']);
    expect(namesIn(a, 'ethernets')).toEqual(['eno2']);
    expectPartition(SANS_VRF_10_SPACE, a, b);
    expect(b).toBe(
      'network:\n' +
        '  version: 2\n' +
        '  renderer: networkd\n' +
        '  ethernets:\n' +
        '    eno1:\n' +
        '      dhcp4: no\n' +
        '      addresses:\n' +
        '        - 203.0.113.10/24\n' +
        '      routes:\n' +
        '        - to: 0.0.0.0/0\n' +
        '          via: 203.0.113.1\n' +
        '      nameservers:\n' +
        '        addresses:\n' +
        '          - 1.1.1.1\n',
    );
  });

  it('bonded shape: the bond, every member, and the bond VLANs move to B; protectedInBond is set', () => {
    const { a, b, protectedInBond } = splitNetplanByProtectedInterface(BONDED, 'eno8');
    expect(protectedInBond).toBe(true);
    expect(namesIn(b, 'bonds')).toEqual(['bond0']);
    expect(namesIn(b, 'ethernets')).toEqual(['eno7', 'eno8']);
    expect(namesIn(b, 'vlans')).toEqual(['bond0.121']);
    expect(namesIn(a, 'bonds')).toEqual([]);
    expect(namesIn(a, 'ethernets')).toEqual(['eno1']);
    expect(namesIn(a, 'vlans')).toEqual(['eno1.5']);
    expect(Object.keys(network(a))).toEqual(['version', 'renderer', 'ethernets', 'vlans']);
    expectPartition(BONDED, a, b);
  });

  it('bonded shape: naming the bond or a bond VLAN selects the same protected set', () => {
    const viaMember = splitNetplanByProtectedInterface(BONDED, 'eno8');
    expect(splitNetplanByProtectedInterface(BONDED, 'bond0')).toEqual(viaMember);
    expect(splitNetplanByProtectedInterface(BONDED, 'bond0.121')).toEqual(viaMember);
  });

  it('vlan-on-protected: a non-bonded interface with several VLANs drags all of them to B', () => {
    const { a, b, protectedInBond } = splitNetplanByProtectedInterface(BONDED, 'eno1');
    expect(protectedInBond).toBe(false);
    expect(namesIn(b, 'ethernets')).toEqual(['eno1']);
    expect(namesIn(b, 'vlans')).toEqual(['eno1.5']);
    expect(namesIn(a, 'bonds')).toEqual(['bond0']);
    expect(namesIn(a, 'vlans')).toEqual(['bond0.121']);
    expectPartition(BONDED, a, b);
  });

  it('iface not found: returns the input verbatim as A with an empty B', () => {
    for (const yaml of [DEFAULT_FAMILY, SANS_VRF_10_SPACE, BONDED]) {
      expect(splitNetplanByProtectedInterface(yaml, 'wt0')).toEqual({ a: yaml, b: '', protectedInBond: false });
    }
  });

  it('idempotence: splitting A again with the same interface returns A unchanged', () => {
    for (const [yaml, iface] of [
      [DEFAULT_FAMILY, 'eno8'],
      [SANS_VRF_10_SPACE, 'eno1'],
      [BONDED, 'eno8'],
    ] as const) {
      const { a } = splitNetplanByProtectedInterface(yaml, iface);
      expect(splitNetplanByProtectedInterface(a, iface)).toEqual({ a, b: '', protectedInBond: false });
    }
  });

  it('idempotence: splitting B again with the same interface returns B byte-for-byte', () => {
    const { b, protectedInBond } = splitNetplanByProtectedInterface(BONDED, 'eno8');
    const again = splitNetplanByProtectedInterface(b, 'eno8');
    expect(again.b).toBe(b);
    expect(again.protectedInBond).toBe(protectedInBond);
    expect(netplanDefinesInterfaces(network(again.a))).toBe(false);
  });

  it('keeps non-interface network keys on A only', () => {
    const yaml = DEFAULT_FAMILY.replace('  renderer: networkd\n', '  renderer: networkd\n  openvswitch: {}\n');
    const { a, b } = splitNetplanByProtectedInterface(yaml, 'eno8');
    expect(network(a).openvswitch).toEqual({});
    expect(network(b).openvswitch).toBeUndefined();
  });

  it('rejects a document without a network mapping', () => {
    expect(() => splitNetplanByProtectedInterface('foo: bar\n', 'eno1')).toThrow(/network/);
    expect(() => splitNetplanByProtectedInterface('', 'eno1')).toThrow(/network/);
  });
});

// Pins the shared guard both sides depend on: the agent refuses to deliver an
// interface-less netplan and the hub classifies the same shape as no_plan.
describe('NETPLAN_SECTION_KEYS', () => {
  it('pins the exact section list; editing it must be a deliberate cross-side change', () => {
    expect(NETPLAN_SECTION_KEYS).toEqual(['ethernets', 'bonds', 'vlans', 'bridges']);
  });
});

describe('netplanDefinesInterfaces', () => {
  it('is true only when some interface section has at least one entry', () => {
    expect(netplanDefinesInterfaces({ version: 2 })).toBe(false);
    expect(netplanDefinesInterfaces({ version: 2, ethernets: {} })).toBe(false);
    expect(netplanDefinesInterfaces({ version: 2, ethernets: { eno1: {} } })).toBe(true);
    expect(netplanDefinesInterfaces({ version: 2, bonds: { bond0: {} } })).toBe(true);
    expect(netplanDefinesInterfaces(null)).toBe(false);
    expect(netplanDefinesInterfaces([])).toBe(false);
  });

  it('is true when any section has at least one entry', () => {
    expect(netplanDefinesInterfaces({ version: 2, ethernets: { eno1: { dhcp4: true } } })).toBe(true);
    expect(netplanDefinesInterfaces({ bonds: { bond0: { interfaces: ['eno1'] } } })).toBe(true);
    expect(netplanDefinesInterfaces({ vlans: { vlan10: { id: 10 } } })).toBe(true);
    expect(netplanDefinesInterfaces({ bridges: { br0: { dhcp4: true } } })).toBe(true);
  });

  it('is false when every section is absent', () => {
    expect(netplanDefinesInterfaces({})).toBe(false);
    expect(netplanDefinesInterfaces({ version: 2 })).toBe(false);
  });

  it('is false when sections are present but empty', () => {
    expect(netplanDefinesInterfaces({ ethernets: {}, bonds: {}, vlans: {}, bridges: {} })).toBe(false);
  });

  it('is false when sections are null or not mappings', () => {
    expect(netplanDefinesInterfaces({ ethernets: null })).toBe(false);
    expect(netplanDefinesInterfaces({ ethernets: 'eno1' })).toBe(false);
    expect(netplanDefinesInterfaces({ ethernets: ['eno1'] })).toBe(false);
  });

  it('is false when the network value itself is not a mapping', () => {
    expect(netplanDefinesInterfaces(undefined)).toBe(false);
    expect(netplanDefinesInterfaces(null)).toBe(false);
    expect(netplanDefinesInterfaces('network')).toBe(false);
    expect(netplanDefinesInterfaces(['ethernets'])).toBe(false);
  });
});
