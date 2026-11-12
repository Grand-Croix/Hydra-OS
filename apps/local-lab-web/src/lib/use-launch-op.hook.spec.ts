// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { streamPaths, type StackOp } from '@/contract';

const mocks = vi.hoisted(() => ({
  opsQuery: vi.fn(),
  runsQuery: vi.fn(),
  sudoAvailable: false,
  startMutateAsync: vi.fn(),
  cancelMutate: vi.fn(),
  cacheSudoMutate: vi.fn(),
  refetch: vi.fn(),
  confirmApply: vi.fn(),
  prompt: vi.fn(),
  open: vi.fn(),
}));
vi.mock('@/lib/use-apply-confirm', () => ({
  useApplyConfirm: () => ({ confirmApply: mocks.confirmApply, prompt: mocks.prompt }),
}));
vi.mock('@/lib/use-log-stream', () => ({ useLogStream: () => ({ open: mocks.open }) }));
vi.mock('@/lib/api', () => ({
  tsr: {
    listStackOps: { useQuery: mocks.opsQuery },
    listRuns: { useQuery: mocks.runsQuery },
    getSudoStatus: {
      useQuery: () => ({
        data: { status: 200, body: { available: mocks.sudoAvailable } },
        refetch: () => Promise.resolve({ data: { status: 200, body: { available: mocks.sudoAvailable } } }),
      }),
    },
    startStackRun: { useMutation: () => ({ mutateAsync: mocks.startMutateAsync, isPending: false }) },
    cancelRun: { useMutation: () => ({ mutate: mocks.cancelMutate, isPending: false }) },
    cacheSudo: { useMutation: () => ({ mutate: mocks.cacheSudoMutate, isPending: false }) },
  },
}));

import { errText } from '@/features/datastore/shared/error-banner';

import { useLaunchOp, type LaunchOpts } from './use-launch-op';
import { OPS_POLL_MS, useOps } from './use-ops';
import { peekRecreating } from './use-restart-state';

type SudoHandlers = {
  onSuccess: (res: { status: number; body: unknown }) => void;
  onError: (err: unknown) => void;
};

const op = (over: Partial<StackOp> & Pick<StackOp, 'id'>): StackOp => ({
  label: over.id,
  task: `task-${over.id}`,
  description: 'd',
  section: 'stack',
  group: 'bringup',
  destructive: false,
  needsSudo: false,
  lanes: [over.section ?? 'stack'],
  ...over,
});

const CATALOG: StackOp[] = [
  op({ id: 'reconcile' }),
  op({ id: 'fleet-up', section: 'fleet', needsSudo: true }),
  op({ id: 'fleet-apply', section: 'fleet', needsSudo: true }),
  op({ id: 'fleet-planes-apply', section: 'fleet', needsSudo: true }),
  op({ id: 'fleet-rebuild', section: 'fleet', group: 'destructive', destructive: true, needsSudo: true }),
  op({ id: 'reinit', group: 'destructive', destructive: true, needsSudo: true }),
  op({ id: 'nuke', group: 'destructive', destructive: true }),
];

const posted = (): unknown => mocks.startMutateAsync.mock.calls.at(-1)?.[0];

const lastSudoHandlers = (): SudoHandlers => {
  const call = mocks.cacheSudoMutate.mock.calls.at(-1);
  if (!call) throw new Error('cacheSudo.mutate was not called');
  return call[1];
};

function launcher(onError = vi.fn()) {
  const view = renderHook(() => useLaunchOp({ onError }));
  return { view, onError };
}

async function startLaunch(view: ReturnType<typeof launcher>['view'], opId: string, opts?: LaunchOpts) {
  const outcome = { settled: false, runId: null as string | null };
  act(() => {
    void view.result.current.launch(opId, opts).then((runId) => {
      outcome.settled = true;
      outcome.runId = runId;
    });
  });
  await waitFor(() => expect(outcome.settled || view.result.current.gate !== null).toBe(true));
  return outcome;
}

async function launchAnswering(opId: string, opts?: LaunchOpts) {
  const prompts: string[] = [];
  mocks.confirmApply.mockImplementation(() => {
    prompts.push('plan');
    return Promise.resolve({ proceed: true, allowDataLoss: true });
  });
  mocks.cacheSudoMutate.mockImplementation((_vars: unknown, cbs: SudoHandlers) =>
    cbs.onSuccess({ status: 200, body: { ok: true } }),
  );
  const { view, onError } = launcher();
  const outcome = await startLaunch(view, opId, opts);
  const gate = view.result.current.gate;
  if (gate) {
    prompts.push(gate.needsPassword ? 'sudo' : 'confirm');
    act(() => gate.confirm());
  }
  await waitFor(() => expect(outcome.settled).toBe(true));
  return { prompts, body: posted(), runId: outcome.runId, onError };
}

beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
  mocks.sudoAvailable = false;
  mocks.opsQuery.mockReturnValue({ data: { status: 200, body: CATALOG }, refetch: mocks.refetch });
  mocks.runsQuery.mockReturnValue({ data: { status: 200, body: [] }, refetch: mocks.refetch });
  mocks.startMutateAsync.mockResolvedValue({ status: 200, body: { runId: 'run-1' } });
  mocks.confirmApply.mockResolvedValue({ proceed: true, allowDataLoss: false });
});
afterEach(cleanup);

describe('useLaunchOp prompt order and posted body', () => {
  it.each<[string, boolean, string[], Record<string, unknown>]>([
    ['reconcile', true, [], { allowDataLoss: false, force: false, confirmDestructive: false }],
    ['fleet-up', true, [], { allowDataLoss: false, force: false, confirmDestructive: false }],
    ['fleet-up', false, ['sudo'], { allowDataLoss: false, force: false, confirmDestructive: false }],
    ['fleet-rebuild', true, ['confirm'], { allowDataLoss: false, force: false, confirmDestructive: true }],
    ['fleet-rebuild', false, ['sudo'], { allowDataLoss: false, force: false, confirmDestructive: true }],
    ['nuke', true, ['confirm'], { allowDataLoss: false, force: false, confirmDestructive: true }],
    ['fleet-apply', true, ['plan'], { allowDataLoss: true, force: false, confirmDestructive: false }],
    ['fleet-apply', false, ['plan', 'sudo'], { allowDataLoss: true, force: false, confirmDestructive: false }],
    ['fleet-planes-apply', false, ['sudo'], { allowDataLoss: false, force: false, confirmDestructive: false }],
  ])('%s with sudo cached=%s prompts %j', async (opId, sudoCached, prompts, body) => {
    mocks.sudoAvailable = sudoCached;

    const result = await launchAnswering(opId);

    expect(result.prompts).toEqual(prompts);
    expect(result.body).toEqual({ body: { opId, ...body } });
    expect(result.runId).toBe('run-1');
  });

  it('carries a caller force through, the planes-apply override', async () => {
    mocks.sudoAvailable = true;

    const result = await launchAnswering('fleet-planes-apply', { force: true });

    expect(result.body).toEqual({
      body: { opId: 'fleet-planes-apply', allowDataLoss: false, force: true, confirmDestructive: false },
    });
  });

  it('opens the run log on the stream once the lab answers', async () => {
    mocks.sudoAvailable = true;

    await launchAnswering('reconcile');

    expect(mocks.open).toHaveBeenCalledWith(streamPaths.run('run-1'));
  });

  it('opens the run log on a stream the caller hands it', async () => {
    const callerOpen = vi.fn();
    const view = renderHook(() => useLaunchOp({ onError: vi.fn(), stream: { open: callerOpen } as never }));

    await act(async () => {
      await view.result.current.launch('reconcile');
    });

    expect(callerOpen).toHaveBeenCalledWith(streamPaths.run('run-1'));
    expect(mocks.open).not.toHaveBeenCalled();
  });
});

describe('useLaunchOp consent', () => {
  it('never posts fleet-rebuild before the gate is confirmed', async () => {
    mocks.sudoAvailable = true;
    const { view } = launcher();

    await startLaunch(view, 'fleet-rebuild');

    expect(view.result.current.gate?.destructive).toBe(true);
    expect(mocks.startMutateAsync).not.toHaveBeenCalled();
  });

  it('posts nothing and resolves null when the gate is cancelled', async () => {
    mocks.sudoAvailable = true;
    const { view } = launcher();
    const outcome = await startLaunch(view, 'fleet-rebuild');

    act(() => view.result.current.gate?.cancel());
    await waitFor(() => expect(outcome.settled).toBe(true));

    expect(outcome.runId).toBeNull();
    expect(view.result.current.gate).toBeNull();
    expect(mocks.startMutateAsync).not.toHaveBeenCalled();
  });

  it('posts nothing when the plan modal is declined', async () => {
    mocks.sudoAvailable = true;
    mocks.confirmApply.mockResolvedValue({ proceed: false, allowDataLoss: false });
    const { view } = launcher();

    const outcome = await startLaunch(view, 'fleet-apply');

    expect(outcome.runId).toBeNull();
    expect(mocks.startMutateAsync).not.toHaveBeenCalled();
  });

  it('refuses an op the registry does not list, naming it', async () => {
    const { view, onError } = launcher();

    const outcome = await startLaunch(view, 'mystery-op');

    expect(outcome.runId).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("does not list 'mystery-op'"));
    expect(mocks.startMutateAsync).not.toHaveBeenCalled();
  });
});

describe('useLaunchOp sudo gate', () => {
  const openSudoGate = async () => {
    const { view } = launcher();
    const outcome = await startLaunch(view, 'fleet-up');
    act(() => view.result.current.gate?.confirm());
    return { view, outcome };
  };

  it('surfaces the throttle message and its retry hint when the cooldown refuses the attempt', async () => {
    const { view } = await openSudoGate();

    act(() =>
      lastSudoHandlers().onError({ status: 429, body: { error: 'too many rejected sudo attempts; retry in 30s' } }),
    );

    expect(view.result.current.gate?.error).toBe('too many rejected sudo attempts; retry in 30s');
    expect(mocks.startMutateAsync).not.toHaveBeenCalled();
  });

  it('surfaces the in-flight throttle refusal rather than blaming the password', async () => {
    const { view } = await openSudoGate();

    act(() => lastSudoHandlers().onError({ status: 429, body: { error: 'a sudo attempt is already in flight' } }));

    expect(view.result.current.gate?.error).toBe('a sudo attempt is already in flight');
  });

  it('still reports a rejected password from the 401 body', async () => {
    const { view } = await openSudoGate();

    act(() => lastSudoHandlers().onError({ status: 401, body: { error: 'sudo password rejected' } }));

    expect(view.result.current.gate?.error).toBe('sudo password rejected');
  });

  it('falls back to the generic message for a failure carrying no server message', async () => {
    const { view } = await openSudoGate();

    act(() => lastSudoHandlers().onError({ status: 500, body: {} }));

    expect(view.result.current.gate?.error).toBe('failed to validate sudo');
  });

  it('falls back to the generic message when the request never reached the lab', async () => {
    const { view } = await openSudoGate();

    act(() => lastSudoHandlers().onError(new Error('network down')));

    expect(view.result.current.gate?.error).toBe('failed to validate sudo');
  });

  it('launches the op and clears the gate once the credential is cached', async () => {
    const { view, outcome } = await openSudoGate();

    act(() => lastSudoHandlers().onSuccess({ status: 200, body: { ok: true } }));
    await waitFor(() => expect(outcome.settled).toBe(true));

    expect(posted()).toEqual({
      body: { opId: 'fleet-up', allowDataLoss: false, force: false, confirmDestructive: false },
    });
    expect(view.result.current.gate).toBeNull();
  });
});

describe('useLaunchOp refusals', () => {
  const refuseWith = async (opId: string, err: unknown) => {
    mocks.sudoAvailable = true;
    mocks.startMutateAsync.mockRejectedValueOnce(err);
    return launchAnswering(opId);
  };

  it('reports a 412 refusal with the message the lab sent', async () => {
    const result = await refuseWith('reconcile', {
      status: 412,
      body: { error: "stack op 'reconcile' is destructive — resend it with confirmDestructive: true" },
    });

    expect(result.runId).toBeNull();
    expect(result.onError).toHaveBeenCalledWith(expect.stringContaining('confirmDestructive'));
  });

  it('reports the busy-lane refusal the server rejected the launch with', async () => {
    const result = await refuseWith('reconcile', { status: 409, body: { error: 'a stack op is already running' } });

    expect(result.onError).toHaveBeenCalledWith('a stack op is already running');
    expect(mocks.prompt).not.toHaveBeenCalled();
  });

  it('reports the preflight reason a failed sudo check answers 503 with', async () => {
    const result = await refuseWith('fleet-up', { status: 503, body: { error: 'sudo -n is unavailable' } });

    expect(result.onError).toHaveBeenCalledWith('sudo -n is unavailable');
  });

  it('falls back to a generic message when the refusal carries none', async () => {
    const result = await refuseWith('reconcile', new Error('network down'));

    expect(result.onError).toHaveBeenCalledWith('start failed');
  });

  it('honours an empty server message as deliberate toast suppression', async () => {
    const result = await refuseWith('reconcile', { status: 409, body: { error: '' } });

    expect(result.onError).not.toHaveBeenCalled();
  });

  it('prompts to force the flip when a 409 names in-flight saga jobs, and relaunches with force on confirm', async () => {
    mocks.prompt.mockResolvedValue(true);

    const result = await refuseWith('fleet-planes-apply', { status: 409, body: { error: 'blocked', activeJobs: 2 } });

    expect(result.onError).not.toHaveBeenCalled();
    expect(mocks.prompt).toHaveBeenCalledWith(expect.stringContaining('2 saga jobs'));
    expect(result.body).toEqual({
      body: { opId: 'fleet-planes-apply', allowDataLoss: false, force: true, confirmDestructive: false },
    });
    expect(result.runId).toBe('run-1');
  });

  it('sends nothing more when the force prompt is declined', async () => {
    mocks.prompt.mockResolvedValue(false);

    const result = await refuseWith('fleet-planes-apply', { status: 409, body: { error: 'blocked', activeJobs: 1 } });

    expect(mocks.prompt.mock.calls[0][0]).toContain('1 saga job still in flight');
    expect(mocks.startMutateAsync).toHaveBeenCalledTimes(1);
    expect(result.runId).toBeNull();
  });

  it('stamps the session before a recreation op can take the api down', async () => {
    mocks.startMutateAsync.mockImplementationOnce(() => {
      expect(peekRecreating()?.opId).toBe('reinit');
      return Promise.resolve({ status: 200, body: { runId: 'run-2' } });
    });

    const result = await launchAnswering('reinit');

    expect(result.runId).toBe('run-2');
    expect(peekRecreating()?.opId).toBe('reinit');
  });

  it('withdraws the stamp when the recreation was refused before it started', async () => {
    const result = await refuseWith('reinit', { status: 409, body: { error: 'a fleet op is already running' } });

    expect(result.runId).toBeNull();
    expect(peekRecreating()).toBeNull();
  });

  it('leaves no stamp behind for an op that never takes the api down', async () => {
    mocks.sudoAvailable = true;

    await launchAnswering('reconcile');

    expect(peekRecreating()).toBeNull();
  });

  it('polls the op registry from the launcher alone so a page without useOps recovers from a failed fetch', () => {
    launcher();

    expect(mocks.opsQuery).toHaveBeenCalledWith(expect.objectContaining({ refetchInterval: OPS_POLL_MS }));
  });
});

describe('useOps', () => {
  it('launches a clicked op through the gate and hands the run to the page', async () => {
    mocks.sudoAvailable = true;
    const onRun = vi.fn();
    const view = renderHook(() => useOps('stack', onRun, vi.fn()));

    act(() => view.result.current.onOpClick(CATALOG[0]));

    await waitFor(() => expect(onRun).toHaveBeenCalledWith('reconcile', 'run-1'));
    expect(view.result.current.activeOp).toBe('reconcile');
  });

  it('leaves no ring highlight on an op the server refused', async () => {
    mocks.sudoAvailable = true;
    mocks.startMutateAsync.mockRejectedValueOnce({ status: 409, body: { error: 'busy' } });
    const onError = vi.fn();
    const view = renderHook(() => useOps('stack', vi.fn(), onError));

    act(() => view.result.current.onOpClick(CATALOG[0]));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('busy'));
    expect(view.result.current.activeOp).toBeNull();
  });

  it('polls the op registry so a failed fetch recovers without a remount', () => {
    renderHook(() => useOps('stack', vi.fn(), vi.fn()));

    expect(mocks.opsQuery).toHaveBeenCalledWith(expect.objectContaining({ refetchInterval: OPS_POLL_MS }));
    expect(OPS_POLL_MS).toBeGreaterThan(0);
  });

  it('hands the caller the failure that left the registry empty', () => {
    mocks.opsQuery.mockReturnValue({ data: undefined, error: new Error('Failed to fetch'), refetch: mocks.refetch });

    const view = renderHook(() => useOps('stack', vi.fn(), vi.fn()));

    expect(view.result.current.allOps).toEqual([]);
    expect(errText(view.result.current.opsData, view.result.current.opsError)).toBe('Failed to fetch');
  });

  it('reports no failure for a registry that answered with an empty list', () => {
    mocks.opsQuery.mockReturnValue({ data: { status: 200, body: [] }, error: null, refetch: mocks.refetch });

    const view = renderHook(() => useOps('stack', vi.fn(), vi.fn()));

    expect(view.result.current.allOps).toEqual([]);
    expect(errText(view.result.current.opsData, view.result.current.opsError)).toBeNull();
  });

  it('surfaces a non-200 registry response as the failure text', () => {
    mocks.opsQuery.mockReturnValue({
      data: { status: 500, body: { error: 'process-compose socket is gone' } },
      refetch: mocks.refetch,
    });

    const view = renderHook(() => useOps('stack', vi.fn(), vi.fn()));

    expect(errText(view.result.current.opsData, view.result.current.opsError)).toBe('process-compose socket is gone');
  });
});
