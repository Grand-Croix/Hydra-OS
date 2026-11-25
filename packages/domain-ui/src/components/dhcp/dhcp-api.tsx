import { createContext, useContext, type ReactNode } from 'react';

import type {
  DhcpLease,
  DhcpReservation,
  IpRange,
  PrefixDhcpConfig,
  PrefixDhcpServing,
  UpdatePrefixDhcpConfig,
  ZoneDhcpPrefixSummary,
  ZoneServiceTuning,
} from '@repo/api-client';

// The slices of a prefix and an IP range the DHCP pages read, so each app maps its own record shape onto them.
export type DhcpPrefixRef = { prefix: string; zoneId: string | null };
export type DhcpIpRange = Pick<IpRange, 'id' | 'start' | 'end' | 'status' | 'purpose'>;

// Each method resolves to the 200 body and throws any other response whole (see `okBody`).
export interface DhcpApi {
  prefix(prefixId: string): Promise<DhcpPrefixRef>;
  zonePrefixes(zoneId: string): Promise<ZoneDhcpPrefixSummary[]>;
  prefixConfig(prefixId: string): Promise<PrefixDhcpConfig>;
  updatePrefixConfig(prefixId: string, body: UpdatePrefixDhcpConfig): Promise<PrefixDhcpConfig>;
  serving(prefixId: string): Promise<PrefixDhcpServing>;
  reservations(prefixId: string): Promise<DhcpReservation[]>;
  leases(prefixId: string): Promise<DhcpLease[]>;
  // absent where the app cannot revoke a lease; the leases card then renders no revoke action
  revokeLease?(zoneId: string, ip: string): Promise<DhcpLease>;
  ipRanges(prefixId: string): Promise<DhcpIpRange[]>;
  serviceTuning(zoneId: string): Promise<ZoneServiceTuning>;
  updateServiceTuning(zoneId: string, body: ZoneServiceTuning): Promise<ZoneServiceTuning>;
  // a null href renders its label as plain text (or omits it), for pages the app does not have
  hrefs: {
    zone(zoneId: string): string | null;
    prefixDhcp(zoneId: string, prefixId: string): string | null;
    prefixIpam(prefixId: string): string | null;
    device(deviceId: string): string | null;
    interface(interfaceId: string): string | null;
  };
}

const DhcpApiContext = createContext<DhcpApi | null>(null);

export function DhcpApiProvider({ api, children }: { api: DhcpApi; children: ReactNode }) {
  return <DhcpApiContext.Provider value={api}>{children}</DhcpApiContext.Provider>;
}

export function useDhcpApi(): DhcpApi {
  const api = useContext(DhcpApiContext);
  if (api === null) throw new Error('useDhcpApi must be used within a DhcpApiProvider');
  return api;
}

// The prefix keys nest under the keys the apps' own tsr queries use for the whole response; sharing the
// prefix keeps every existing invalidation working, the suffix stops the two cached shapes colliding.
const BODY = 'body';

export const dhcpKeys = {
  zonePrefixes: (zoneId: string) => ['zone', zoneId, 'dhcp-prefixes'] as const,
  prefix: (prefixId: string) => ['prefix', prefixId, BODY] as const,
  prefixConfig: (prefixId: string) => ['prefix', prefixId, 'dhcp-config', BODY] as const,
  serving: (prefixId: string) => ['prefix', prefixId, 'dhcp-serving', BODY] as const,
  reservations: (prefixId: string) => ['prefix', prefixId, 'dhcp-reservations', BODY] as const,
  leases: (prefixId: string) => ['prefix-dhcp-leases', prefixId] as const,
  ipRanges: (prefixId: string) => ['ip-ranges', { prefixId }] as const,
  serviceTuning: (zoneId: string) => ['zone', zoneId, 'service-tuning'] as const,
};

export const dhcpInvalidationKeys = {
  prefixConfig: (prefixId: string) => ['prefix', prefixId, 'dhcp-config'] as const,
};

export function isZoneDhcpPrefixesKey(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === 'zone' && queryKey[2] === 'dhcp-prefixes';
}
