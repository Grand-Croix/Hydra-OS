import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { vi } from 'vitest';

import type { DhcpLease, DhcpReservation, IpamPrefix, IpRange, PrefixDhcpConfig } from '@repo/api-client';
import { unwrapErrorMessage } from '@repo/utils';

import { createToastingMutationCache } from '../../../mutation-cache';
import { DhcpApiProvider, type DhcpApi } from '../dhcp-api';

const unexpected = () => Promise.reject(new Error('unexpected dhcp call'));

export function fakeDhcpApi(over: Partial<DhcpApi> = {}): DhcpApi {
  return {
    prefix: vi.fn(unexpected),
    zonePrefixes: vi.fn(unexpected),
    prefixConfig: vi.fn(unexpected),
    updatePrefixConfig: vi.fn(unexpected),
    serving: vi.fn(unexpected),
    reservations: vi.fn(unexpected),
    leases: vi.fn(unexpected),
    ipRanges: vi.fn(unexpected),
    serviceTuning: vi.fn(unexpected),
    updateServiceTuning: vi.fn(unexpected),
    hrefs: {
      zone: (zoneId) => `/zones/${zoneId}`,
      prefixDhcp: (zoneId, prefixId) => `/zones/${zoneId}/dhcp/${prefixId}`,
      prefixIpam: (prefixId) => `/prefixes/${prefixId}`,
      device: (deviceId) => `/servers/${deviceId}`,
      interface: (interfaceId) => `/interfaces/${interfaceId}`,
    },
    ...over,
  };
}

export function renderWithDhcp(ui: ReactElement, api: DhcpApi = fakeDhcpApi()): RenderResult {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    // The hosts' real toasting cache, with web's extractor.
    mutationCache: createToastingMutationCache({
      errorMessage: (error) => unwrapErrorMessage(error, 'Something went wrong'),
    }),
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <DhcpApiProvider api={api}>{children}</DhcpApiProvider>
      </QueryClientProvider>
    );
  }
  return render(ui, { wrapper: Wrapper });
}

export const authoritativeConfig: PrefixDhcpConfig = {
  dhcpMode: 'AUTHORITATIVE',
  dhcpLeaseTtlSeconds: 600,
  ipxeBuildTarget: 'IPXE',
  dhcpOptions: [],
  dhcpProxyAllowedMacs: [],
  dhcpProxyPeerAuthoritative: false,
  dhcpRelayAgentIp: null,
  gatewayIp: '10.0.0.77',
};

const ID = '11111111-1111-4111-8111-111111111111';

export function prefixFixture(zoneId: string | null): IpamPrefix {
  return {
    id: ID,
    prefix: '10.0.0.0/24',
    status: 'ACTIVE',
    role: 'PRIMARY',
    description: null,
    zoneId,
    organizationId: ID,
    vrfId: null,
    parentId: null,
    vlanId: null,
    vrrpVipId: null,
    associatedPrefixId: null,
    prefixRoleId: null,
    bondParameters: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
  };
}

export const leaseFixture: DhcpLease = {
  ip: '10.0.0.5',
  mac: 'aa:bb:cc:dd:ee:ff',
  hostname: 'node-1',
  expiresAt: 4_102_444_800,
};

export const reservationFixture: DhcpReservation = {
  mac: 'aa:bb:cc:dd:ee:01',
  ip: '10.0.0.9',
  hostname: 'node-9',
  ipxeBuildTarget: null,
  deviceId: ID,
  interfaceId: ID,
};

export function ipRangeFixture(over: Partial<IpRange> = {}): IpRange {
  return {
    id: ID,
    start: '10.0.0.100',
    end: '10.0.0.200',
    status: 'ACTIVE',
    purpose: 'DHCP pool',
    organizationId: ID,
    prefixId: ID,
    vrfId: null,
    zoneId: null,
    roleId: null,
    prefix: { id: ID, prefix: '10.0.0.0/24' },
    vrf: null,
    zone: null,
    role: null,
    size: '101',
    usedCount: 0,
    tags: [],
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    ...over,
  };
}
