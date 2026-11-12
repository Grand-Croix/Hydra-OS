import { ConflictException } from '@nestjs/common';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const execFileMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (orig) => ({
  ...(await orig<typeof import('node:child_process')>()),
  execFile: (...a: unknown[]) => execFileMock(...a),
}));

import { type RunSection, type RunStatus } from '../../contract';
import { stackEnv } from '../../ports';
import { NULL_OP_LEASE_GATE } from '../../runner/op-lease-gate';
import { type RunState } from '../../runner/runner.service';
import { FleetOpRegistry } from '../fleet-op-registry';
import { FleetVerifyService } from '../fleet-verify.service';

const HEALTHY = JSON.stringify({
  status: 'healthy',
  planes: { vm: true, baremetal: false },
  findings: [],
  summary: { checked: 2, ok: 2, findings: 0 },
});

const FINDINGS = JSON.stringify({
  status: 'findings',
  planes: { vm: true, baremetal: false },
  findings: [{ node: 'cpu-1', kind: 'ipmi-sim-down', healable: true, detail: 'ipmi_sim (BMC) is down' }],
  summary: { checked: 2, ok: 1, findings: 1 },
});

type StackRunEntry = {
  runId: string;
  section: RunSection;
  opId: string;
  label: string;
  status: RunStatus;
  startedAt: number;
  exitCode: number | null;
};

function makeRunner(stackRuns: StackRunEntry[] = []) {
  return {
    repoRoot: '/repo',
    list: vi.fn((section?: RunSection) => (section === 'stack' ? stackRuns : [])),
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
        nodeIndex: null,
      }),
    ),
    spawnPty: vi.fn((_run: RunState, _cmd: string, _argv: string[]): Promise<number | null> => Promise.resolve(0)),
    emit: vi.fn(),
    finalize: vi.fn(),
  };
}

const DESIRED = '/state/run/fleet.desired.yaml';

function makeVerify(
  runner: ReturnType<typeof makeRunner>,
  registry?: FleetOpRegistry,
  desired: string | null = DESIRED,
) {
  const reg = registry ?? new FleetOpRegistry(runner as never, NULL_OP_LEASE_GATE);
  const rendered = { renderDesiredFleetYaml: vi.fn(() => Promise.resolve(desired)) };
  return new FleetVerifyService(runner as never, reg, rendered as never);
}

describe('FleetVerifyService.verify', () => {
  beforeEach(() => {
    execFileMock.mockReset();
  });
  afterEach(() => vi.clearAllMocks());

  it('parses the report from stdout when verify exits 2 (findings are not an error)', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) =>
      cb(Object.assign(new Error('exit 2'), { code: 2, stdout: FINDINGS, stderr: '' })),
    );
    const report = await makeVerify(makeRunner()).verify();
    expect(report.status).toBe('findings');
    expect(report.findings[0].kind).toBe('ipmi-sim-down');
  });

  it('serves a second verify from the 5s TTL cache without a second python spawn', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));
    const svc = makeVerify(makeRunner());
    await svc.verify();
    await svc.verify();
    expect(execFileMock).toHaveBeenCalledTimes(1);
  });

  it('joins concurrent verify calls onto one python spawn', async () => {
    let pendingCb: ((e: unknown, r: unknown) => void) | null = null;
    execFileMock.mockImplementation((_c: unknown, _a: unknown, _o: unknown, cb: (e: unknown, r: unknown) => void) => {
      pendingCb = cb;
    });
    const svc = makeVerify(makeRunner());

    const first = svc.verify();
    const second = svc.verify();
    await vi.waitFor(() => expect(pendingCb).not.toBeNull());
    pendingCb!(null, { stdout: HEALTHY, stderr: '' });

    const [a, b] = await Promise.all([first, second]);
    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('spawns python again for a call past the 5s TTL once the first run has resolved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));
      const svc = makeVerify(makeRunner());
      await svc.verify();
      vi.setSystemTime(Date.now() + 5_001);
      await svc.verify();
      expect(execFileMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands the verifier the probe budget and gives the process longer than that to report', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));
    await makeVerify(makeRunner()).verify();

    const [, argv, opts] = execFileMock.mock.calls[0];
    const budgetAt = argv.indexOf('--probe-budget-seconds');
    expect(budgetAt).toBeGreaterThanOrEqual(0);
    expect(argv[budgetAt + 1]).toBe('120');
    expect(opts.timeout).toBeGreaterThan(120_000);
  });

  it('runs the verifier against this slot endpoints and storage tree', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));
    await makeVerify(makeRunner()).verify();

    const [, , opts] = execFileMock.mock.calls[0];
    expect(opts.env).toMatchObject(stackEnv());
    expect(opts.env).toHaveProperty('BRIDGE_ENDPOINT');
    expect(opts.env).toHaveProperty('BRIDGE_PERSISTENT_STORAGE');
    expect(opts.env.PATH).toBe(process.env.PATH);
  });

  it('throws when the engine emits malformed JSON', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: 'not json', stderr: '' }));
    await expect(makeVerify(makeRunner()).verify()).rejects.toThrow();
  });

  it('rethrows the original engine error for a genuine failure even when stdout carries noise', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) =>
      cb(Object.assign(new Error('engine exploded'), { code: 1, stdout: 'Traceback: not json', stderr: 'boom' })),
    );
    await expect(makeVerify(makeRunner()).verify()).rejects.toThrow('engine exploded');
  });
});

describe('FleetVerifyService.heal', () => {
  beforeEach(() => {
    execFileMock.mockReset();
  });
  afterEach(() => vi.clearAllMocks());

  it('recomputes verify after a heal invalidates the cache', async () => {
    execFileMock.mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));
    const runner = makeRunner();
    const svc = makeVerify(runner);
    await svc.verify();
    expect(execFileMock).toHaveBeenCalledTimes(1);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    await svc.verify();
    expect(execFileMock).toHaveBeenCalledTimes(2);
  });

  it('re-runs verify for the post-heal snapshot when a heal invalidates the cache mid-flight', async () => {
    const runner = makeRunner();
    const svc = makeVerify(runner);
    let pendingCb: ((e: unknown, r: unknown) => void) | null = null;
    execFileMock
      .mockImplementationOnce((_c: unknown, _a: unknown, _o: unknown, cb: (e: unknown, r: unknown) => void) => {
        pendingCb = cb;
      })
      .mockImplementation((_c, _a, _o, cb) => cb(null, { stdout: HEALTHY, stderr: '' }));

    const pending = svc.verify();
    await vi.waitFor(() => expect(pendingCb).not.toBeNull());

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    pendingCb!(null, { stdout: FINDINGS, stderr: '' });
    const report = await pending;

    expect(report.status).toBe('healthy');
    expect(execFileMock).toHaveBeenCalledTimes(2);
  });

  it('hands the healer the same probe budget as verify', async () => {
    const runner = makeRunner();
    const svc = makeVerify(runner);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(runner.spawnPty).toHaveBeenCalledWith(
      expect.anything(),
      'python',
      expect.arrayContaining(['--probe-budget-seconds', '120']),
      expect.anything(),
    );
  });

  it('runs the healer against this slot endpoints and storage tree', async () => {
    const runner = makeRunner();
    const svc = makeVerify(runner);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(runner.spawnPty).toHaveBeenCalledWith(
      expect.anything(),
      'python',
      expect.anything(),
      expect.objectContaining({
        ...stackEnv(),
        BRIDGE_ENDPOINT: expect.any(String),
        BRIDGE_PERSISTENT_STORAGE: expect.any(String),
      }),
    );
  });

  it('hands the healer the saved config render so a saved-but-not-applied edit trips the drift refusal', async () => {
    const runner = makeRunner();
    const svc = makeVerify(runner);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    const [, , argv] = runner.spawnPty.mock.calls[0];
    expect(argv.slice(argv.indexOf('--heal'))).toEqual(['--heal', '--source', DESIRED]);
    expect(runner.emit).toHaveBeenCalledWith(
      expect.anything(),
      '\r\n[heal] rendering the saved fleet config to check it for drift…\r\n',
    );
  });

  it('fails the heal without spawning when the saved config cannot be rendered', async () => {
    const runner = makeRunner();
    const svc = makeVerify(runner, undefined, null);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(runner.spawnPty).not.toHaveBeenCalled();
    expect(runner.finalize).toHaveBeenCalledWith(expect.anything(), 1);
    expect(() => svc.heal()).not.toThrow();
  });

  it('propagates a 409 when the fleet lease is already held', () => {
    const runner = makeRunner();
    const registry = new FleetOpRegistry(runner as never, NULL_OP_LEASE_GATE);
    registry.acquire({ kind: 'fleet' }, 'reset cpu-1');
    const svc = makeVerify(runner, registry);

    expect(() => svc.heal()).toThrow(ConflictException);
    expect(runner.create).not.toHaveBeenCalled();
  });

  it('releases the fleet lease after a spawn failure so a fresh heal succeeds', async () => {
    const runner = makeRunner();
    runner.spawnPty = vi.fn(() => Promise.reject(new Error('boom')));
    const svc = makeVerify(runner);

    svc.heal();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    expect(() => svc.heal()).not.toThrow();
  });
});
