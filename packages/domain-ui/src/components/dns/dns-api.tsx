import { createContext, useContext, type ReactNode } from 'react';

import type {
  CreateDnsDomain,
  CreateDnsRecord,
  DnsDomain,
  DnsRecord,
  UpdateDnsDomain,
  UpdateDnsRecord,
  ZoneDnsConfig,
} from '@repo/api-client';

// Each method resolves to the success body and throws any other response whole, the shape tsr query hooks surface.
export interface DnsApi {
  config(zoneId: string): Promise<ZoneDnsConfig>;
  updateConfig(zoneId: string, body: ZoneDnsConfig): Promise<ZoneDnsConfig>;
  domains(zoneId: string): Promise<DnsDomain[]>;
  createDomain(zoneId: string, body: CreateDnsDomain): Promise<DnsDomain>;
  updateDomain(zoneId: string, domainId: string, body: UpdateDnsDomain): Promise<DnsDomain>;
  deleteDomain(zoneId: string, domainId: string): Promise<void>;
  records(zoneId: string, domainId: string): Promise<DnsRecord[]>;
  createRecord(zoneId: string, domainId: string, body: CreateDnsRecord): Promise<DnsRecord>;
  updateRecord(zoneId: string, domainId: string, recordId: string, body: UpdateDnsRecord): Promise<DnsRecord>;
  deleteRecord(zoneId: string, domainId: string, recordId: string): Promise<void>;
  hrefs: {
    // null when the app has no page for the device
    server(deviceId: string): string | null;
  };
}

const DnsApiContext = createContext<DnsApi | null>(null);

export function DnsApiProvider({ api, children }: { api: DnsApi; children: ReactNode }) {
  return <DnsApiContext.Provider value={api}>{children}</DnsApiContext.Provider>;
}

export function useDnsApi(): DnsApi {
  const api = useContext(DnsApiContext);
  if (api === null) throw new Error('useDnsApi must be used within a DnsApiProvider');
  return api;
}

export const dnsKeys = {
  config: (zoneId: string) => ['zone', zoneId, 'dns-config'] as const,
  domains: (zoneId: string) => ['zone', zoneId, 'dns-domains'] as const,
  records: (zoneId: string, domainId: string) => ['zone', zoneId, 'dns-domains', domainId, 'records'] as const,
};
