import { describe, expect, it } from 'vitest';

import { isFallbackDhcpNetplan } from '../netplan-fallback';

const FALLBACK_DHCP_NETPLAN = `
network:
  version: 2
  ethernets:
    all:
      match:
        name: '*'
      dhcp4: true
`;

const STATIC_NETPLAN = `
network:
  version: 2
  ethernets:
    eno1:
      match:
        macaddress: aa:bb:cc:dd:ee:01
      addresses:
        - 10.0.0.10/24
      routes:
        - to: default
          via: 10.0.0.1
`;

describe('isFallbackDhcpNetplan', () => {
  it('names the hub wildcard dhcp netplan as the fallback', () => {
    expect(isFallbackDhcpNetplan(FALLBACK_DHCP_NETPLAN)).toBe(true);
  });

  it('treats a static netplan as not the fallback', () => {
    expect(isFallbackDhcpNetplan(STATIC_NETPLAN)).toBe(false);
  });

  it('treats a netplan without the ethernets shape as not the fallback', () => {
    expect(isFallbackDhcpNetplan('network:\n  ethernets: 7')).toBe(false);
  });
});
