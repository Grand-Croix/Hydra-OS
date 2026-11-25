import type { ReactNode } from 'react';
import { vi } from 'vitest';

import { CommissioningApiProvider, type CommissioningApi } from '../commissioning-api';

const unexpected = () => Promise.reject(new Error('unexpected commissioning call'));

export function fakeCommissioningApi(over: Partial<CommissioningApi> = {}): CommissioningApi {
  return {
    managementSubnets: vi.fn(unexpected),
    scan: vi.fn(unexpected),
    pollScan: vi.fn(unexpected),
    enrich: vi.fn(unexpected),
    cancelEnrichment: vi.fn(unexpected),
    refreshEnrichment: vi.fn(unexpected),
    validate: vi.fn(unexpected),
    commission: vi.fn(unexpected),
    progress: vi.fn(unexpected),
    acknowledge: vi.fn(unexpected),
    cancel: vi.fn(unexpected),
    retry: vi.fn(unexpected),
    retryStep: vi.fn(unexpected),
    ...over,
  };
}

export function withCommissioningApi(api: CommissioningApi = fakeCommissioningApi()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <CommissioningApiProvider api={api}>{children}</CommissioningApiProvider>;
  };
}
