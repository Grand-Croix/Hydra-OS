// proves a progress-row action the hub refuses (okBody throws the response whole) toasts the hub's message and
// still refetches progress, instead of escaping the click handler as an unhandled rejection.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { CommissioningProgressItem } from '@repo/api-client';

const { toast } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast }));

import { DiagnosticsApiProvider, type DiagnosticsApi } from '../../../hooks/use-diagnostics-api';
import { CommissionPage } from '../commission-page';
import { fakeCommissioningApi, withCommissioningApi } from './fake-commissioning-api';

const ZONE = 'zone-1';
const item: CommissioningProgressItem = {
  deviceId: 'dev-1',
  bmcMac: '52:54:00:AA:BB:CC',
  bmcIp: '10.99.1.31',
  nicMac: null,
  nicIp: null,
  serial: null,
  deviceStatus: 'PLANNED',
  zoneId: ZONE,
  zoneOnline: true,
  lifecycleFailed: false,
  lifecycleQualified: false,
  sagaSteps: [],
  cancelledAttempts: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const refuse = () => Promise.reject(new Error('not used here'));
const diagnostics: DiagnosticsApi = {
  bootTrail: refuse,
  bootReadiness: refuse,
  healthSummary: refuse,
  listHealthChecks: refuse,
  requestHealthCheck: refuse,
  listDeviceTokens: refuse,
  listJobs: async () => ({ data: [], meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } }),
  jobEvents: refuse,
  jobLogsPage: refuse,
  solLogsPage: refuse,
  gates: { isLoading: false, can: () => true },
  hrefs: {
    jobs: () => '',
    diagnostics: () => '',
    health: () => '',
    prefix: () => null,
    zone: () => null,
    zoneCommission: () => null,
  },
};

describe('CommissionPage progress actions', () => {
  it('toasts a refused cancel and refetches progress', async () => {
    const progress = vi.fn(async () => ({ success: true, data: [item] }));
    const cancel = vi.fn(() => Promise.reject({ status: 409, body: { message: 'Device is not in a failed state' } }));
    const api = fakeCommissioningApi({ managementSubnets: async () => ({ subnets: [] }), progress, cancel });
    const Api = withCommissioningApi(api);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <DiagnosticsApiProvider api={diagnostics}>
          <Api>{children}</Api>
        </DiagnosticsApiProvider>
      </QueryClientProvider>
    );

    render(<CommissionPage zoneId={ZONE} search={{}} setSearch={() => undefined} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /^Cancel commissioning of/ }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Device is not in a failed state'));
    await waitFor(() => expect(progress.mock.calls.length).toBeGreaterThan(1));
  });
});
