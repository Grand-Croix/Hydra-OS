import { createContext, useContext, type ReactNode } from 'react';

import type {
  CommissioningActionResponse,
  CommissioningDeviceInput,
  CommissioningDevicesResponse,
  CommissioningEnrichRequest,
  CommissioningEnrichResponse,
  CommissioningProgressResponse,
  CommissioningRefreshEnrichmentResponse,
  CommissioningScanPollResponse,
  CommissioningScanResponse,
  CommissioningValidateResponse,
  ScannedDevice,
  ZoneLiveOs,
} from '@repo/api-client';

// Each method resolves to the 200 body and throws any other response whole (see `okBody`).
export interface CommissioningApi {
  managementSubnets(zoneId: string): Promise<{ subnets: string[] }>;
  // absent where the app cannot create a prefix; the scan panel then hides its add-subnet input
  addManagementSubnet?(zoneId: string, prefix: string): Promise<{ prefix: string }>;
  scan(zoneId: string, body: { subnets?: string[] }): Promise<CommissioningScanResponse>;
  pollScan(zoneId: string, sessionId: string): Promise<CommissioningScanPollResponse>;
  enrich(zoneId: string, body: CommissioningEnrichRequest): Promise<CommissioningEnrichResponse>;
  cancelEnrichment(zoneId: string, planId: string): Promise<CommissioningActionResponse>;
  refreshEnrichment(zoneId: string, devices: ScannedDevice[]): Promise<CommissioningRefreshEnrichmentResponse>;
  validate(zoneId: string, devices: CommissioningDeviceInput[]): Promise<CommissioningValidateResponse>;
  commission(zoneId: string, devices: CommissioningDeviceInput[]): Promise<CommissioningDevicesResponse>;
  progress(zoneId: string): Promise<CommissioningProgressResponse>;
  acknowledge(zoneId: string, deviceId: string): Promise<CommissioningActionResponse>;
  cancel(zoneId: string, deviceId: string): Promise<CommissioningActionResponse>;
  retry(zoneId: string, deviceId: string, device: CommissioningDeviceInput): Promise<CommissioningActionResponse>;
  retryStep(zoneId: string, deviceId: string): Promise<CommissioningActionResponse>;
  // absent where the app has no zone live OS read; the device row then labels the choice "Zone default"
  zoneLiveOs?(zoneId: string): Promise<ZoneLiveOs>;
}

const CommissioningApiContext = createContext<CommissioningApi | null>(null);

export function CommissioningApiProvider({ api, children }: { api: CommissioningApi; children: ReactNode }) {
  return <CommissioningApiContext.Provider value={api}>{children}</CommissioningApiContext.Provider>;
}

export function useCommissioningApi(): CommissioningApi {
  const api = useContext(CommissioningApiContext);
  if (api === null) throw new Error('useCommissioningApi must be used within a CommissioningApiProvider');
  return api;
}

export const commissioningKeys = {
  managementSubnets: (zoneId: string) => ['commissioning-mgmt-subnets', zoneId] as const,
  progress: (zoneId: string) => ['commissioning-progress', zoneId] as const,
  scan: (zoneId: string, sessionId: string | null) => ['commissioning-scan', zoneId, sessionId] as const,
  zoneLiveOs: (zoneId: string) => ['zone', zoneId, 'live-os'] as const,
};
