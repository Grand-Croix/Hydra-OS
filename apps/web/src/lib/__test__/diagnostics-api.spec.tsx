import type { LifecycleJobEventsResponse, LifecycleJobSummary, PaginatedResponse } from '@repo/api-client';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  listDeploymentJobs,
  getDeploymentJobEvents,
  listLifecycleJobs,
  listLifecycleJobEvents,
  getCommissioningPreflight,
  getCommissioningBootTrail,
  listCommissioningAttempts,
  listCommissioningAttemptEvents,
  getCommissioningAttemptLogs,
  gate,
} = vi.hoisted(() => ({
  listDeploymentJobs: vi.fn(),
  getDeploymentJobEvents: vi.fn(),
  listLifecycleJobs: vi.fn(),
  listLifecycleJobEvents: vi.fn(),
  getCommissioningPreflight: vi.fn(),
  getCommissioningBootTrail: vi.fn(),
  listCommissioningAttempts: vi.fn(),
  listCommissioningAttemptEvents: vi.fn(),
  getCommissioningAttemptLogs: vi.fn(),
  gate: { canView: false },
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    listDeploymentJobs: { query: listDeploymentJobs },
    getDeploymentJobEvents: { query: getDeploymentJobEvents },
    listLifecycleJobs: { query: listLifecycleJobs },
    listLifecycleJobEvents: { query: listLifecycleJobEvents },
    getCommissioningPreflight: { query: getCommissioningPreflight },
    getCommissioningBootTrail: { query: getCommissioningBootTrail },
    listCommissioningAttempts: { query: listCommissioningAttempts },
    listCommissioningAttemptEvents: { query: listCommissioningAttemptEvents },
    getCommissioningAttemptLogs: { query: getCommissioningAttemptLogs },
  },
}));

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: () => false, isLoading: false, permissions: new Set<string>() }),
}));

vi.mock('~/hooks/use-can-view-job-history', () => ({
  useCanViewJobHistory: () => ({ canView: gate.canView, isPending: false }),
}));

import { useHubDeploymentDiagnosticsApi, useHubZoneOnboardingDiagnosticsApi } from '../diagnostics-api';

const summary: LifecycleJobSummary = {
  id: '44444444-4444-4444-4444-444444444444',
  jobType: 'Provision',
  phase: 'RUNNING',
  deviceId: 'dev-1',
  deploymentId: 'dep-1',
  source: 'UI',
  performedBy: null,
  error: null,
  createdAt: '2026-09-18T15:25:28.000Z',
  completedAt: null,
};

const page: PaginatedResponse<LifecycleJobSummary> = {
  data: [summary],
  meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
};

const events: LifecycleJobEventsResponse = { data: [], meta: { truncated: false, cap: 500 } };
const query = { page: 1, pageSize: 20 };

afterEach(() => {
  vi.clearAllMocks();
  gate.canView = false;
});

describe('useHubDeploymentDiagnosticsApi', () => {
  it('reads the masked deployment routes for a viewer without job history and opens the jobs gate', async () => {
    listDeploymentJobs.mockResolvedValue({ status: 200, body: page });
    getDeploymentJobEvents.mockResolvedValue({ status: 200, body: events });
    const { result } = renderHook(() => useHubDeploymentDiagnosticsApi('dep-1'));

    expect(result.current.gates.can('jobs.view')).toBe(true);
    expect(result.current.gates.can('job-logs.access')).toBe(false);
    await expect(result.current.listJobs({ deploymentId: 'dep-1' }, query)).resolves.toEqual(page);
    await expect(result.current.jobEvents('job-1')).resolves.toEqual(events);

    expect(listDeploymentJobs).toHaveBeenCalledWith({ params: { id: 'dep-1' }, query });
    expect(getDeploymentJobEvents).toHaveBeenCalledWith({ params: { id: 'dep-1', jobId: 'job-1' } });
    expect(listLifecycleJobs).not.toHaveBeenCalled();
    expect(listLifecycleJobEvents).not.toHaveBeenCalled();
  });

  it('leaves a viewer with job history on the operator routes', async () => {
    gate.canView = true;
    listLifecycleJobs.mockResolvedValue({ status: 200, body: page });
    listLifecycleJobEvents.mockResolvedValue({ status: 200, body: events });
    const { result } = renderHook(() => useHubDeploymentDiagnosticsApi('dep-1'));

    expect(result.current.gates.can('jobs.view')).toBe(true);
    await expect(result.current.listJobs({ deploymentId: 'dep-1' }, query)).resolves.toEqual(page);
    await expect(result.current.jobEvents('job-1')).resolves.toEqual(events);

    expect(listLifecycleJobs).toHaveBeenCalledWith({ query: { ...query, deploymentId: 'dep-1' } });
    expect(listLifecycleJobEvents).toHaveBeenCalledWith({ params: { jobId: 'job-1' } });
    expect(listDeploymentJobs).not.toHaveBeenCalled();
    expect(getDeploymentJobEvents).not.toHaveBeenCalled();
  });
});

describe('useHubZoneOnboardingDiagnosticsApi', () => {
  const ZONE = '55555555-5555-4555-8555-555555555555';

  it('routes the zone reads and the job reads to the commissioning routes', async () => {
    const readiness = { zoneId: ZONE, ready: true };
    const trail = { zoneId: ZONE, pxeMac: null };
    const logs = { entries: [], nextCursor: null };
    getCommissioningPreflight.mockResolvedValue({ status: 200, body: readiness });
    getCommissioningBootTrail.mockResolvedValue({ status: 200, body: trail });
    listCommissioningAttempts.mockResolvedValue({ status: 200, body: page });
    listCommissioningAttemptEvents.mockResolvedValue({ status: 200, body: events });
    getCommissioningAttemptLogs.mockResolvedValue({ status: 200, body: logs });
    const { result } = renderHook(() => useHubZoneOnboardingDiagnosticsApi(ZONE));

    await expect(result.current.zoneReadiness?.(ZONE)).resolves.toEqual(readiness);
    await expect(result.current.zoneBootTrail?.(ZONE, { bmcIp: '10.99.1.22' })).resolves.toEqual(trail);
    await expect(result.current.listJobs({ zoneId: ZONE }, query)).resolves.toEqual(page);
    await expect(result.current.jobEvents('job-1')).resolves.toEqual(events);
    await expect(result.current.jobLogsPage('job-1', undefined, 50)).resolves.toEqual(logs);

    expect(getCommissioningPreflight).toHaveBeenCalledWith({ params: { zoneId: ZONE } });
    expect(getCommissioningBootTrail).toHaveBeenCalledWith({
      params: { zoneId: ZONE },
      query: { bmcIp: '10.99.1.22' },
    });
    expect(listCommissioningAttempts).toHaveBeenCalledWith({ params: { zoneId: ZONE }, query });
    expect(listCommissioningAttemptEvents).toHaveBeenCalledWith({ params: { zoneId: ZONE, jobId: 'job-1' } });
    expect(getCommissioningAttemptLogs).toHaveBeenCalledWith({
      params: { zoneId: ZONE, jobId: 'job-1' },
      query: { cursor: undefined, limit: 50 },
    });
    expect(listLifecycleJobs).not.toHaveBeenCalled();
    expect(listLifecycleJobEvents).not.toHaveBeenCalled();
  });

  it('opens the jobs gate and keeps every other gate from the hub', () => {
    const { result } = renderHook(() => useHubZoneOnboardingDiagnosticsApi(ZONE));

    expect(result.current.gates.can('jobs.view')).toBe(true);
    expect(result.current.gates.can('job-logs.access')).toBe(false);
    expect(result.current.gates.can('prefix.open')).toBe(false);
  });

  it('throws the non-200 response whole so the forbidden check can read its status', async () => {
    getCommissioningPreflight.mockResolvedValue({ status: 403, body: { message: 'forbidden' } });
    const { result } = renderHook(() => useHubZoneOnboardingDiagnosticsApi(ZONE));

    await expect(result.current.zoneReadiness?.(ZONE)).rejects.toMatchObject({ status: 403 });
  });
});
