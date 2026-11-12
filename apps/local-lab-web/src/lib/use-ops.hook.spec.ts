// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Run, StackOp } from '@/contract';

const mocks = vi.hoisted(() => ({
  opsQuery: vi.fn(),
  runsQuery: vi.fn(),
  cancelMutate: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('@/lib/api', () => ({
  tsr: {
    listStackOps: { useQuery: mocks.opsQuery },
    listRuns: { useQuery: mocks.runsQuery },
    cancelRun: { useMutation: () => ({ mutate: mocks.cancelMutate, isPending: false }) },
  },
}));
vi.mock('@/lib/use-launch-op', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/use-launch-op')>()),
  useLaunchOp: () => ({ launch: vi.fn(async () => null) }),
}));

import { useOps } from './use-ops';

const plainOp: StackOp = {
  id: 'reconcile',
  label: 'Reconcile',
  task: 'stack-reconcile',
  description: 'self-heals the control plane',
  section: 'stack',
  group: 'bringup',
  destructive: false,
  needsSudo: false,
  lanes: ['stack'],
};

describe('useOps run list', () => {
  const fleetOp: StackOp = {
    ...plainOp,
    id: 'fleet-add-commissioning',
    section: 'fleet',
    group: 'bringup',
    lanes: ['fleet'],
  };
  const run = (over: Partial<Run>): Run => ({
    runId: 'r',
    section: 'stack',
    opId: 'fleet-add-commissioning',
    label: 'fleet-add-commissioning',
    status: 'passed',
    startedAt: 1,
    finishedAt: 2,
    exitCode: 0,
    nodeIndex: null,
    origin: null,
    hasLog: true,
    hasResult: false,
    ...over,
  });
  const commissioning = run({ runId: 'add', startedAt: 100 });
  const discover = run({
    runId: 'disc',
    section: 'fleet',
    opId: 'discover',
    label: 'discover cpu-1',
    status: 'failed',
    startedAt: 200,
    exitCode: 1,
  });
  let runsBySection: Record<string, Run[]> = {};

  beforeEach(() => {
    runsBySection = { stack: [commissioning], fleet: [discover] };
    mocks.opsQuery.mockReset();
    mocks.runsQuery.mockReset();
    mocks.opsQuery.mockReturnValue({ data: { status: 200, body: [plainOp, fleetOp] }, refetch: mocks.refetch });
    mocks.runsQuery.mockImplementation((args: { queryData: { query: { section: string } } }) => ({
      data: { status: 200, body: runsBySection[args.queryData.query.section] ?? [] },
      refetch: mocks.refetch,
    }));
  });

  afterEach(cleanup);

  it('lists fleet-section runs such as a failed discover on the fleet page, newest first', () => {
    const view = renderHook(() => useOps('fleet', vi.fn(), vi.fn()));

    expect(view.result.current.runList.map((r) => r.runId)).toEqual(['disc', 'add']);
  });

  it('keeps fleet-section runs off the stack page', () => {
    const view = renderHook(() => useOps('stack', vi.fn(), vi.fn()));

    expect(view.result.current.runList).toEqual([]);
  });

  it('does not treat a running discover as a running registry op', () => {
    runsBySection.fleet = [{ ...discover, status: 'running', exitCode: null, finishedAt: null }];

    const view = renderHook(() => useOps('fleet', vi.fn(), vi.fn()));

    expect(view.result.current.runList.map((r) => r.runId)).toContain('disc');
    expect(view.result.current.activeRun).toBeNull();
  });
});
