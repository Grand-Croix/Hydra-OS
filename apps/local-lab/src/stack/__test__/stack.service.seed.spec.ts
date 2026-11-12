import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { type RunSection } from '../../contract';
import { NULL_OP_LEASE_GATE } from '../../runner/op-lease-gate';
import { RunnerService, type RunState } from '../../runner/runner.service';
import { StackService } from '../stack.service';

function makeRebuild(exitCodes: Record<string, number> = {}) {
  const calls: string[] = [];
  const step = (label: string) => {
    calls.push(label);
    return Promise.resolve(exitCodes[label] ?? 0);
  };
  const runner = {
    create: vi.fn(
      (opts: { section: RunSection; opId: string; label: string }): RunState => ({
        runId: `run-${opts.label}`,
        section: opts.section,
        opId: opts.opId,
        label: opts.label,
        status: 'running',
        startedAt: 1,
        exitCode: null,
        log$: new Subject<string>(),
        lines: [],
        bytes: 0,
      }),
    ),
    emit: vi.fn(),
    spawn: vi.fn((_run: RunState, cmd: string, args: string[]) => step(cmd === 'bash' ? 'seed' : args.join(' '))),
    spawnPty: vi.fn((_run: RunState, _cmd: string, args: string[]) => step(args[args.length - 1])),
    finalize: vi.fn(),
  };
  const rendered = { refreshFleetYaml: vi.fn(() => Promise.resolve('/repo/fleet.yml')) };
  const fleet = { planesChangePending: vi.fn(() => false), invalidatePending: vi.fn() };
  const overlay = { overlayEntries: vi.fn(() => ({})), recordApplied: vi.fn() };
  const pc = { stopAndWait: vi.fn(() => Promise.resolve(true)) };
  const fleetNet = { captureApplyPlan: vi.fn(() => Promise.resolve(null)), networkStale: vi.fn(() => false) };
  const svc = new StackService(
    runner as unknown as RunnerService,
    {} as never,
    overlay as never,
    rendered as never,
    pc as never,
    {} as never,
    fleet as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    fleetNet as never,
    NULL_OP_LEASE_GATE,
  );
  return { svc, runner, pc, calls };
}

describe('StackService fleet-rebuild seed ordering', () => {
  it('fleetRebuild spawns the seed before the nuke', async () => {
    const { svc, runner, calls } = makeRebuild({ init: 2 });
    svc.start('fleet-rebuild');
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(calls).toEqual(['seed', 'nuke', '-m local.fleet withdraw-atoms', 'init']);
    expect(runner.finalize.mock.calls[0][1]).toBe(2);
  });

  it('fleetRebuild never nukes when the seed fails', async () => {
    const { svc, runner, pc, calls } = makeRebuild({ seed: 3 });
    svc.start('fleet-rebuild');
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(calls).toEqual(['seed']);
    expect(runner.spawnPty).not.toHaveBeenCalled();
    expect(pc.stopAndWait).not.toHaveBeenCalled();
    expect(runner.finalize.mock.calls[0][1]).toBe(3);
  });
});
