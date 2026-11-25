import { describe, expect, it } from 'vitest';

import { isJitGroupName, jitGrantName, networkResourceName, zoneObjectNames } from '../netbird-names';

const ZONE = { id: '33333333-3333-4333-8333-333333333333', name: 'zone-a', uuidSuffix: 'a1b2c3' };

const UNSUFFIXED_ZONE = { ...ZONE, uuidSuffix: null };

describe('isJitGroupName', () => {
  it.each([ZONE, UNSUFFIXED_ZONE])('matches the group jitGrantName names for zone %#', (zone) => {
    const name = jitGrantName(zone, 'user@example.com', 'abcd1234');

    expect(name).toBe(`Brokkr JIT (${zone.uuidSuffix ?? zone.id}) - zone-a - user@example.com - abcd1234`);
    expect(isJitGroupName(name)).toBe(true);
  });

  it.each([zoneObjectNames(ZONE).zoneGroup, 'Brokkr JIT a1b2c3', 'Brokkr Bridges', 'brokkr JIT (a1b2c3)'])(
    'does not match %s',
    (name) => {
      expect(isJitGroupName(name)).toBe(false);
    },
  );
});

describe('networkResourceName', () => {
  it.each([
    ['Lab Gear (rack 7)', 'a1b2c3-lab-gear-rack-7-10.0.9.0/24'],
    ['  Storage / iSCSI  ', 'a1b2c3-storage-iscsi-10.0.9.0/24'],
    ['IPMI_Net-2', 'a1b2c3-ipmi-net-2-10.0.9.0/24'],
    ['Café Wi-Fi', 'a1b2c3-caf-wi-fi-10.0.9.0/24'],
    ['management', 'a1b2c3-management-10.0.9.0/24'],
    ['***', 'a1b2c3--10.0.9.0/24'],
  ])("slugs the unmapped label '%s' as brokkr-app does", (label, name) => {
    expect(networkResourceName(ZONE, label, '10.0.9.0/24')).toBe(name);
  });
});
