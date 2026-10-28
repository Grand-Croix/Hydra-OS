import { describe, expect, it } from 'vitest';
import { DeviceSpecHelper, type DeviceSpecColumns } from '../device-spec.helper';

type Interfaces = NonNullable<DeviceSpecColumns['interfaces']>;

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
