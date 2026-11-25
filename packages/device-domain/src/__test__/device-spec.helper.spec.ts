import { EgressType } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { DeviceSpecHelper, type DeviceSpecColumns } from '../device-spec.helper';

type Interfaces = NonNullable<DeviceSpecColumns['interfaces']>;

type NatIpAddress = { address: string; natOutside?: { address: string }[] };

function natIface(mgmtOnly: boolean, ipAddresses: NatIpAddress[]): Interfaces[number] {
  return { mgmtOnly, ipAddresses } as unknown as Interfaces[number];
}

function slot(address: string, deletedAt: Date | null = null) {
  return { id: `ip-${address}`, address, deletedAt, vrf: null };
}

function iface(mgmtOnly: boolean, addresses: string[]): Interfaces[number] {
  return { mgmtOnly, ipAddresses: addresses.map((address) => ({ address })) } as unknown as Interfaces[number];
}

const interfaces = [iface(false, ['10.0.0.9/24', '2001:db8::9/64']), iface(true, ['192.168.1.9/24'])];

describe('DeviceSpecHelper primary IPs', () => {
  it('prefers the stored slots over the interface guess', () => {
    const device = {
      interfaces,
      primaryIp4: slot('10.0.0.1/24'),
      primaryIp6: slot('2001:db8::1/64'),
      oobIp: slot('192.168.1.1/24'),
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.0.0.1');
    expect(DeviceSpecHelper.ipv6(device)).toBe('2001:db8::1');
    expect(DeviceSpecHelper.ipmiIp(device)).toBe('192.168.1.1');
  });

  it('falls back to the interface guess when a slot is empty', () => {
    const device = { interfaces, primaryIp4: null, primaryIp6: undefined, oobIp: null };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.0.0.9');
    expect(DeviceSpecHelper.ipv6(device)).toBe('2001:db8::9');
    expect(DeviceSpecHelper.ipmiIp(device)).toBe('192.168.1.9');
  });

  it('ignores a slot whose address was soft-deleted', () => {
    const device = {
      interfaces,
      primaryIp4: slot('10.0.0.1/24', new Date()),
      oobIp: slot('192.168.1.1/24', new Date()),
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.0.0.9');
    expect(DeviceSpecHelper.ipmiIp(device)).toBe('192.168.1.9');
  });

  it('returns empty values when neither a slot nor an interface carries an address', () => {
    expect(DeviceSpecHelper.ipv4({})).toBe('');
    expect(DeviceSpecHelper.ipmiIp({})).toBeNull();
  });
});

describe('DeviceSpecHelper.privateIpv4', () => {
  const natOutside = [{ address: '203.0.113.5/32' }];

  it('returns the NAT inside address on a mapped NAT device, pairing with the public ipv4()', () => {
    const device = {
      egressType: EgressType.NAT,
      interfaces: [natIface(false, [{ address: '10.0.0.5/24', natOutside }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBe('10.0.0.5');
    expect(DeviceSpecHelper.ipv4(device)).toBe('203.0.113.5');
  });

  it('prefers the address that owns the public mapping over earlier unmapped data IPv4s', () => {
    const device = {
      egressType: EgressType.NAT,
      interfaces: [natIface(false, [{ address: '10.5.0.83/24' }, { address: '10.0.0.5/24', natOutside }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBe('10.0.0.5');
  });

  it('falls back to the first data IPv4 on an unmapped NAT device, where ipv4() is suppressed', () => {
    const device = {
      egressType: EgressType.NAT,
      interfaces: [natIface(false, [{ address: '10.5.0.83/24' }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBe('10.5.0.83');
    expect(DeviceSpecHelper.ipv4(device)).toBe('');
  });

  it('returns null on a Public device, where the interface address is the public one', () => {
    const device = {
      egressType: EgressType.Public,
      interfaces: [natIface(false, [{ address: '203.0.113.5/24' }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBeNull();
    expect(DeviceSpecHelper.ipv4(device)).toBe('203.0.113.5');
  });

  it('returns null on an unclassified device (egressType null, no zone default), where ipv4() is the unverified interface address', () => {
    // Discovery never wrote egressType and no zone default was read; ipv4() falls through to the raw,
    // possibly-private interface address, so privateIpv4 must not echo it.
    const device = {
      egressType: null,
      interfaces: [natIface(false, [{ address: '10.5.0.83/24' }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBeNull();
    expect(DeviceSpecHelper.ipv4(device)).toBe('10.5.0.83');
  });

  it('shows the interface address on an unmapped Private device and has no separate private half', () => {
    const device = {
      egressType: EgressType.Private,
      interfaces: [natIface(false, [{ address: '10.10.10.5/24' }])],
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.10.10.5');
    expect(DeviceSpecHelper.privateIpv4(device)).toBeNull();
  });

  it('inherits the zone default when the device egressType is null', () => {
    const iface = natIface(false, [{ address: '10.10.10.5/24' }]);
    const zone = { name: 'z', region: null };

    expect(
      DeviceSpecHelper.ipv4({
        egressType: null,
        zone: { ...zone, defaultEgressType: EgressType.NAT },
        interfaces: [iface],
      }),
    ).toBe('');
    expect(
      DeviceSpecHelper.ipv4({
        egressType: null,
        zone: { ...zone, defaultEgressType: EgressType.Private },
        interfaces: [iface],
      }),
    ).toBe('10.10.10.5');
  });

  it('lets the device egressType override the zone default', () => {
    const device = {
      egressType: EgressType.Private,
      zone: { name: 'z', region: null, defaultEgressType: EgressType.NAT },
      interfaces: [natIface(false, [{ address: '10.10.10.5/24' }])],
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.10.10.5');
  });

  it('skips mgmt-only interfaces and non-IPv4 addresses', () => {
    const device = {
      egressType: EgressType.NAT,
      interfaces: [natIface(true, [{ address: '192.168.1.1/24' }]), natIface(false, [{ address: '2001:db8::1/64' }])],
    };

    expect(DeviceSpecHelper.privateIpv4(device)).toBeNull();
  });

  describe('with a live primaryIp4 slot', () => {
    const first = { address: '10.0.0.5/24', natOutside: [{ address: '203.0.113.5/32' }] };
    const second = { address: '10.0.0.6/24', natOutside: [{ address: '203.0.113.6/32' }] };
    const device = {
      egressType: EgressType.NAT,
      interfaces: [natIface(false, [first, second])],
    };

    it("follows the slot holding the second mapping's public address to its inside address", () => {
      expect(DeviceSpecHelper.privateIpv4({ ...device, primaryIp4: slot('203.0.113.6/32') })).toBe('10.0.0.6');
    });

    it('follows the slot holding an inside address directly', () => {
      expect(DeviceSpecHelper.privateIpv4({ ...device, primaryIp4: slot('10.0.0.6/24') })).toBe('10.0.0.6');
    });

    it('falls back to the old selection when the slot matches no interface address', () => {
      expect(DeviceSpecHelper.privateIpv4({ ...device, primaryIp4: slot('203.0.113.9/32') })).toBe('10.0.0.5');
    });
  });
});

describe('DeviceSpecHelper ipmiMac', () => {
  const nic = (mgmtOnly: boolean, macAddress: string | null) =>
    ({ mgmtOnly, macAddress, ipAddresses: [] }) as unknown as Interfaces[number];

  it('returns the first mgmt-only interface MAC, skipping data NICs and blank MACs', () => {
    const device = { interfaces: [nic(false, 'aa:aa'), nic(true, null), nic(true, 'bb:bb'), nic(true, 'cc:cc')] };

    expect(DeviceSpecHelper.ipmiMac(device)).toBe('bb:bb');
  });

  it('returns null without a mgmt-only MAC', () => {
    expect(DeviceSpecHelper.ipmiMac({ interfaces: [nic(false, 'aa:aa')] })).toBeNull();
    expect(DeviceSpecHelper.ipmiMac({})).toBeNull();
  });
});

describe('DeviceSpecHelper region', () => {
  it('names the zone region when the zone has one', () => {
    expect(DeviceSpecHelper.region({ zone: { name: 'sim-zone', region: { name: 'North America' } } })).toBe(
      'North America',
    );
  });

  it('falls back to the zone name when no region is assigned', () => {
    expect(DeviceSpecHelper.region({ zone: { name: 'sim-zone', region: null } })).toBe('sim-zone');
  });

  it('returns an empty string for a device with no zone', () => {
    expect(DeviceSpecHelper.region({})).toBe('');
  });
});

describe('DeviceSpecHelper.mac', () => {
  let ifaceSeq = 0;
  function macIface(opts: {
    mgmtOnly?: boolean;
    macAddress?: string;
    addresses?: string[];
    natOutside?: { address: string }[];
  }): Interfaces[number] {
    ifaceSeq += 1;
    const id = `if-${ifaceSeq}`;
    return {
      id,
      name: `eth${ifaceSeq}`,
      type: null,
      enabled: true,
      mtu: null,
      macAddress: opts.macAddress ?? null,
      speed: null,
      mgmtOnly: opts.mgmtOnly ?? false,
      markConnected: false,
      mode: null,
      description: null,
      linkType: null,
      guid: null,
      portState: null,
      maxSpeedGbps: null,
      pciDeviceId: null,
      deviceComponentId: null,
      lldpNeighborName: null,
      lldpNeighborPort: null,
      lldpNeighborDescr: null,
      lldpNeighborMgmtIp: null,
      driver: null,
      operstate: null,
      linkOperUp: null,
      linkPhysicalUp: null,
      deviceId: 'device-1',
      lagId: null,
      parentId: null,
      deletedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ipAddresses: (opts.addresses ?? []).map((address, i) => ({
        id: `${id}-ip-${i}`,
        address,
        status: 'ACTIVE',
        dnsName: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        deletedAt: null,
        organizationId: 'org-1',
        vrfId: null,
        interfaceId: id,
        natInsideId: null,
        routingPrefixId: null,
        natOutside: opts.natOutside ?? [],
      })),
    };
  }

  it('pairs the MAC with the NIC owning the stored primary slot, not the first NIC in tier order', () => {
    // eno1 is name-earlier and carries a private IPv4; the public primaryIp4 slot sits on eth0.
    const slotNic = macIface({ macAddress: '02:00:00:00:00:42', addresses: ['192.0.2.10/32'] });
    const device = {
      interfaces: [macIface({ macAddress: '02:00:00:00:00:41', addresses: ['10.0.0.1/24'] }), slotNic],
      primaryIp4: { id: slotNic.ipAddresses[0]?.id, address: '192.0.2.10/32', deletedAt: null, vrf: null },
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('192.0.2.10');
    expect(DeviceSpecHelper.mac(device)).toBe('02:00:00:00:00:42');
  });

  it('pairs the MAC with the NIC owning the primaryIp6 slot when another NIC comes first in row order', () => {
    // eno1 carries an addressed IPv4 and sits first; the primaryIp6 slot sits on eth1.
    const slotNic = macIface({ macAddress: '02:00:00:00:00:52', addresses: ['2001:db8::10/64'] });
    const device = {
      interfaces: [macIface({ macAddress: '02:00:00:00:00:51', addresses: ['10.0.0.1/24'] }), slotNic],
      primaryIp6: { id: slotNic.ipAddresses[0]?.id, address: '2001:db8::10/64', deletedAt: null, vrf: null },
    };

    expect(DeviceSpecHelper.ipv6(device)).toBe('2001:db8::10');
    expect(DeviceSpecHelper.mac(device)).toBe('02:00:00:00:00:52');
  });

  it('returns the MAC of the NIC owning the data address when a MAC-less row comes first', () => {
    // docker0 (no MAC), eno1 (MAC, no address), eth0 (MAC + 192.0.2.10), in that row order.
    const device = {
      interfaces: [
        macIface({}),
        macIface({ macAddress: '02:00:00:00:00:41' }),
        macIface({ macAddress: '02:00:00:00:00:42', addresses: ['192.0.2.10/32'] }),
      ],
    };

    expect(DeviceSpecHelper.mac(device)).toBe('02:00:00:00:00:42');
    expect(DeviceSpecHelper.ipv4(device)).toBe('192.0.2.10');
  });

  it('prefers the NAT-mapped NIC over another addressed one, then IPv4 over IPv6-only', () => {
    const natMapped = {
      interfaces: [
        macIface({ macAddress: 'aa:aa:aa:aa:aa:01', addresses: ['2001:db8::1/64'] }),
        macIface({ macAddress: 'aa:aa:aa:aa:aa:02', addresses: ['10.0.0.2/24'] }),
        macIface({
          macAddress: 'aa:aa:aa:aa:aa:03',
          addresses: ['172.16.8.15/22'],
          natOutside: [{ address: '203.0.113.118/32' }],
        }),
      ],
    };
    const publicV4 = {
      interfaces: [
        macIface({ macAddress: 'aa:aa:aa:aa:aa:01', addresses: ['2001:db8::1/64'] }),
        macIface({ macAddress: 'aa:aa:aa:aa:aa:02', addresses: ['10.0.0.2/24'] }),
      ],
    };

    expect(DeviceSpecHelper.mac(natMapped)).toBe('aa:aa:aa:aa:aa:03');
    expect(DeviceSpecHelper.mac(publicV4)).toBe('aa:aa:aa:aa:aa:02');
  });

  it('keeps row order as the tie-break between equally addressed NICs', () => {
    const device = {
      interfaces: [
        macIface({ macAddress: 'aa:aa:aa:aa:aa:03', addresses: ['10.0.0.3/24'] }),
        macIface({ macAddress: 'aa:aa:aa:aa:aa:02', addresses: ['10.0.0.2/24'] }),
      ],
    };

    expect(DeviceSpecHelper.ipv4(device)).toBe('10.0.0.3');
    expect(DeviceSpecHelper.mac(device)).toBe('aa:aa:aa:aa:aa:03');
  });

  it('falls back to a NIC with a MAC when none is addressed, in either row order', () => {
    const dataNic = macIface({ macAddress: '1c:98:ec:15:df:e4' });
    const device = { interfaces: [macIface({}), dataNic] };
    const reversed = { interfaces: [dataNic, macIface({})] };

    expect(DeviceSpecHelper.mac(device)).toBe('1c:98:ec:15:df:e4');
    expect(DeviceSpecHelper.mac(reversed)).toBe('1c:98:ec:15:df:e4');
  });

  it('skips mgmt NICs for the priority search and never uses them as the data MAC', () => {
    const mgmtOnlyMac = {
      interfaces: [
        macIface({ mgmtOnly: true, macAddress: 'e0:07:1b:f8:b8:62', addresses: ['10.0.0.5/24'] }),
        macIface({ addresses: ['192.168.200.100/24'] }),
      ],
    };
    const mgmtWithFallback = {
      interfaces: [
        macIface({ mgmtOnly: true, macAddress: 'e0:07:1b:f8:b8:62', addresses: ['10.0.0.5/24'] }),
        macIface({ addresses: ['192.168.200.100/24'] }),
        macIface({ macAddress: '1c:98:ec:15:df:e4' }),
      ],
    };

    expect(DeviceSpecHelper.mac(mgmtOnlyMac)).toBeNull();
    expect(DeviceSpecHelper.mac(mgmtWithFallback)).toBe('1c:98:ec:15:df:e4');
  });

  it('returns null when there are no interfaces at all', () => {
    expect(DeviceSpecHelper.mac({})).toBeNull();
    expect(DeviceSpecHelper.mac({ interfaces: [] })).toBeNull();
  });
});
