import { isScannedConfigKey } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { deviceRedisKeys } from '../redis-keys';

const ZONE = '11111111-1111-1111-1111-111111111111';
const MAC = '3c:ec:ef:1a:2b:3c';
const DEVICE = '22222222-2222-2222-2222-222222222222';

describe('deviceRedisKeys', () => {
  it('builds the pxe decision key', () => {
    expect(deviceRedisKeys.dhcpPxeDecision(ZONE, MAC)).toBe(`${ZONE}:dhcp:pxe:${MAC}`);
  });

  it('builds the chain hit key', () => {
    expect(deviceRedisKeys.ipxeChainHit(ZONE, MAC)).toBe(`${ZONE}:ipxe:chain:${MAC}`);
  });

  it('builds the pending discovery key for one mac', () => {
    expect(deviceRedisKeys.discoveryPendingFor(ZONE, MAC)).toBe(`${ZONE}:discovery:pending:${MAC}`);
  });

  it('builds the give-up and fetch keys for one mac', () => {
    expect(deviceRedisKeys.ipxeGiveUp(ZONE, MAC)).toBe(`${ZONE}:ipxe:giveup:${MAC}`);
    expect(deviceRedisKeys.discoveryFetch(ZONE, MAC)).toBe(`${ZONE}:discovery:fetch:${MAC}`);
  });

  it('builds the iso key for one device and the contact key for one address', () => {
    expect(deviceRedisKeys.discoveryIso(ZONE, DEVICE)).toBe(`${ZONE}:discovery:iso:${DEVICE}`);
    expect(deviceRedisKeys.liveContact(ZONE, '10.0.0.5')).toBe(`${ZONE}:live:contact:10.0.0.5`);
  });

  it('builds the live session key for one mac', () => {
    expect(deviceRedisKeys.liveSession(ZONE, MAC)).toBe(`${ZONE}:live:session:${MAC}`);
  });

  it('builds the dhcp lease and lease revoke keys for one address', () => {
    expect(deviceRedisKeys.dhcpLease(ZONE, '10.0.0.5')).toBe(`${ZONE}:dhcp:lease:10.0.0.5`);
    expect(deviceRedisKeys.dhcpLeaseRevoke(ZONE, '10.0.0.5')).toBe(`${ZONE}:dhcp:lease-revoke:10.0.0.5`);
  });

  it('builds the health snapshot key', () => {
    expect(deviceRedisKeys.deviceHealthSnapshot(ZONE, DEVICE)).toBe(`${ZONE}:device-health:${DEVICE}`);
  });
});

describe('deviceRedisKeys against the scanned config key rule', () => {
  it('builds a revoke marker that moves the zone config generation', () => {
    const key = deviceRedisKeys.dhcpLeaseRevoke(ZONE, '10.0.1.5');
    expect(key.startsWith(`${ZONE}:`)).toBe(true);
    expect(isScannedConfigKey(key.slice(ZONE.length + 1))).toBe(true);
  });

  it('builds a lease key that does not', () => {
    const key = deviceRedisKeys.dhcpLease(ZONE, '10.0.1.5');
    expect(key.startsWith(`${ZONE}:`)).toBe(true);
    expect(isScannedConfigKey(key.slice(ZONE.length + 1))).toBe(false);
  });
});
