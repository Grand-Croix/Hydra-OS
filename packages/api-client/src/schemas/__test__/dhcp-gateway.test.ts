import { describe, expect, it } from 'vitest';
import { Ipv4Schema, PrefixDhcpConfigSchema, UpdatePrefixDhcpConfigSchema } from '../ipam';

// Imports schemas by relative path (not the package entry) so the suite does not depend on dist.

describe('Ipv4Schema', () => {
  it.each(['192.168.1.1', '10.0.0.1', '0.0.0.0', '255.255.255.255'])('accepts %s', (ip) => {
    expect(Ipv4Schema.safeParse(ip).success).toBe(true);
  });

  it.each(['256.0.0.1', '01.0.0.1', '1.2.3', '10.0.0.1/24', '', 'not-an-ip', 'fe80::1'])('rejects %s', (ip) => {
    expect(Ipv4Schema.safeParse(ip).success).toBe(false);
  });
});

describe('PrefixDhcpConfig gatewayIp', () => {
  const baseNoGateway = {
    dhcpMode: 'AUTHORITATIVE' as const,
    dhcpLeaseTtlSeconds: 600,
    ipxeBuildTarget: 'IPXE' as const,
    dhcpOptions: [],
    dhcpProxyAllowedMacs: [],
    dhcpProxyPeerAuthoritative: false,
    dhcpRelayAgentIp: null,
  };
  const base = { ...baseNoGateway, gatewayIp: null };

  it('read schema accepts a null gateway', () => {
    expect(PrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: null }).success).toBe(true);
  });

  it('read schema accepts a valid IPv4 gateway', () => {
    expect(PrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: '10.0.0.1' }).success).toBe(true);
  });

  it('read schema rejects an invalid IPv4 gateway', () => {
    expect(PrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: '256.1.1.1' }).success).toBe(false);
  });

  // On reads the server must always include gatewayIp (nullable, not optional).
  it('read schema requires gatewayIp to be present', () => {
    expect(PrefixDhcpConfigSchema.safeParse(baseNoGateway).success).toBe(false);
  });

  // On writes gatewayIp is optional: omitting it leaves the prefix's gateway unchanged.
  it('update schema allows gatewayIp to be omitted', () => {
    expect(UpdatePrefixDhcpConfigSchema.safeParse(baseNoGateway).success).toBe(true);
  });

  it('update schema accepts null (clear) and a valid IPv4 (set)', () => {
    expect(UpdatePrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: null }).success).toBe(true);
    expect(UpdatePrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: '10.0.0.1' }).success).toBe(true);
  });

  it('update schema still rejects an invalid IPv4', () => {
    expect(UpdatePrefixDhcpConfigSchema.safeParse({ ...base, gatewayIp: '999.1.1.1' }).success).toBe(false);
  });
});
