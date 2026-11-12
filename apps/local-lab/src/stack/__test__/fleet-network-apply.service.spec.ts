import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const execFileMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (orig) => ({
  ...(await orig<typeof import('node:child_process')>()),
  execFile: (...a: unknown[]) => execFileMock(...a),
}));

import type { ApplyClass, ApplyPlan } from '@repo/local-lab-contract';

import type { RunState } from '../../runner/runner.service';
import type { LabBridge } from '../../services/overlay-store';
import { FleetNetworkApplyService } from '../fleet-network-apply.service';

const NOOP_PLAN: ApplyPlan = { fallbackFullRebuild: false, reason: null, dataLoss: false, etaSec: 0, items: [] };
const NETWORK_PLAN: ApplyPlan = {
  fallbackFullRebuild: true,
  reason: 'network changed (bmc_cidr)',
  dataLoss: false,
  etaSec: 90,
  items: [
    {
      name: 'network',
      action: 'full-rebuild-required',
      reason: 'network changed (bmc_cidr)',
      fields: ['bmc_cidr'],
      etaSec: 90,
      dataLoss: false,
    },
  ],
};

const makeRun = (cancelled = false): RunState => ({
  runId: 'run-1',
  section: 'stack',
  opId: 'fleet-apply',
  label: 'fleet-apply',
  status: 'running',
  startedAt: 1,
  exitCode: null,
  log$: new Subject<string>(),
  lines: [],
  bytes: 0,
  cancelled,
});

function makeHelper() {
  const events: string[] = [];
  const runner = { repoRoot: '/repo', emit: vi.fn((_run: RunState, text: string) => events.push(text.trim())) };
  const pc = {
    list: vi.fn(() =>
      Promise.resolve([
        { name: 'spoke', status: 'Running' },
        { name: 'spoke-1', status: 'Running' },
        { name: 'spoke-telegraf', status: 'Running' },
        { name: 'spoke-telegraf-manager', status: 'Running' },
        { name: 'spoke-watch', status: 'Running' },
        { name: 'hub-api', status: 'Running' },
      ]),
    ),
    listAll: vi.fn(() => {
      events.push('ready-poll');
      return Promise.resolve([
        { name: 'spoke', status: 'Running', is_ready: 'Ready' },
        { name: 'spoke-1', status: 'Running', is_ready: 'Ready' },
        { name: 'spoke-telegraf', status: 'Running', is_ready: 'Ready' },
        { name: 'spoke-telegraf-manager', status: 'Running', is_ready: 'Ready' },
        { name: 'spoke-watch', status: 'Running', is_ready: 'Ready' },
      ]);
    }),
    restartAndWait: vi.fn((name: string) => {
      events.push(`restart ${name}`);
      return Promise.resolve(true);
    }),
  };
  const catalog = new Map([
    ['spoke', { namespace: 'spoke', label: 'Bridge', port: 8000, disabled: false }],
    ['spoke-telegraf', { namespace: 'spoke', label: 'Bridge telegraf', port: null, disabled: false }],
    ['spoke-telegraf-manager', { namespace: 'spoke', label: 'Bridge telegraf manager', port: null, disabled: false }],
    ['spoke-watch', { namespace: 'spoke', label: 'Bridge build watcher', port: null, disabled: false }],
    ['hub-api', { namespace: 'hub', label: 'Hub API', port: 3000, disabled: false }],
  ]);
  const rendered = { catalogOrEmpty: vi.fn(() => Promise.resolve(catalog)) };
  const overlay = {
    pendingClasses: vi.fn((): ApplyClass[] => []),
    labBridges: vi.fn((): LabBridge[] => [
      { proc: 'spoke', zone: 'sim-zone', replica: 0, port: 8000, grpc: 9082 },
      { proc: 'spoke-1', zone: 'sim-zone', replica: 1, port: 8001, grpc: 9083 },
    ]),
  };
  const helper = new FleetNetworkApplyService(runner, pc, rendered, overlay);
  return { helper, runner, pc, overlay, events };
}

describe('FleetNetworkApplyService', () => {
  beforeEach(() => {
    execFileMock.mockReset();
  });

  it('lists every process the catalog places in the spoke namespace, replicas included', async () => {
    const { helper } = makeHelper();

    await expect(helper.spokeProcesses()).resolves.toEqual([
      'spoke',
      'spoke-1',
      'spoke-telegraf',
      'spoke-telegraf-manager',
      'spoke-watch',
    ]);
  });

  it('restarts the bridges one at a time, gating each on Ready before the next', async () => {
    const { helper, events } = makeHelper();

    await expect(helper.restartSpokes(makeRun())).resolves.toBe(true);

    expect(events.filter((e) => e.startsWith('restart ') || e === 'ready-poll')).toEqual([
      'restart spoke',
      'ready-poll',
      'restart spoke-1',
      'ready-poll',
    ]);
  });

  it('restarts only the bridges and their replicas, never the telegraf siblings or the build watcher', async () => {
    const { helper, pc } = makeHelper();

    await expect(helper.restartSpokes(makeRun())).resolves.toBe(true);

    expect(pc.restartAndWait.mock.calls.map((c) => c[0])).toEqual(['spoke', 'spoke-1']);
  });

  it('a bridge restart leaves a running telegraf manager untouched', async () => {
    const { helper, pc } = makeHelper();
    const gate = vi.spyOn(helper, 'waitProcessesReady');

    await helper.restartSpokes(makeRun());

    expect(pc.restartAndWait).not.toHaveBeenCalledWith('spoke-telegraf-manager');
    expect(gate.mock.calls.map((c) => c[1])).toEqual([['spoke'], ['spoke-1']]);
  });

  it('stops at the first spoke that does not come back and leaves the rest alone', async () => {
    const { helper, pc, events } = makeHelper();
    pc.restartAndWait.mockResolvedValueOnce(false);

    await expect(helper.restartAndGate(makeRun(), '[fleet]', ['spoke', 'spoke-1'])).resolves.toBe(false);

    expect(pc.restartAndWait).toHaveBeenCalledTimes(1);
    expect(events).toContain('[fleet] spoke restart failed (stop or start) — aborting before the gate');
  });

  it('fails the gate when the run is cancelled before the spoke reports Ready', async () => {
    const { helper, pc } = makeHelper();

    await expect(helper.restartAndGate(makeRun(true), '[planes]', ['spoke', 'spoke-1'])).resolves.toBe(false);

    expect(pc.restartAndWait).toHaveBeenCalledTimes(1);
  });

  it('refuses rather than reporting success when no spoke process is supervised', async () => {
    const { helper, pc, events } = makeHelper();
    pc.list.mockResolvedValue([{ name: 'hub-api', status: 'Running' }]);

    await expect(helper.restartSpokes(makeRun())).resolves.toBe(false);

    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(events).toContain('[fleet] no spoke process is supervised — nothing restarted, so nothing is recorded');
  });

  it('calls the network stale while a network save is pending, though the plan leaves it put', () => {
    const { helper, overlay } = makeHelper();

    expect(helper.networkStale(NOOP_PLAN)).toBe(false);
    expect(helper.networkStale(NETWORK_PLAN)).toBe(true);
    overlay.pendingClasses.mockReturnValue(['fleet-net']);
    expect(helper.networkStale(null)).toBe(true);
  });

  it('plans the staged fleet file with the caller env and parses the engine output', async () => {
    const { helper } = makeHelper();
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: JSON.stringify(NETWORK_PLAN), stderr: '' }));

    await expect(helper.captureApplyPlan({ LOCAL_FLEET_PATH: '/state/fleet.yml', HH_ENV: 'local' })).resolves.toEqual(
      NETWORK_PLAN,
    );

    const [cmd, args, opts] = execFileMock.mock.calls[0];
    expect(cmd).toBe('python');
    expect(args).toEqual(['-m', 'local.fleet', 'apply', '--plan', '--source', '/state/fleet.yml']);
    expect(opts).toMatchObject({ cwd: '/repo', env: expect.objectContaining({ HH_ENV: 'local' }) });
  });

  it('answers no plan when the engine fails, so the caller decides what that means', async () => {
    const { helper } = makeHelper();
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(new Error('spawn failed')));

    await expect(helper.captureApplyPlan({ LOCAL_FLEET_PATH: '/state/fleet.yml' })).resolves.toBeNull();
  });
});
