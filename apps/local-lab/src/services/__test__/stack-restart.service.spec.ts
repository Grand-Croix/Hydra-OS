import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APPLY_SATISFIES, RESTART_STALE_AFTER_MS } from '@repo/local-lab-contract';
import { closeDb, getRunRow, insertRunRow } from '../../db/db';
import { RunLedgerService } from '../../ledger/run-ledger.service';
import { RunLogStore } from '../../ledger/run-log-store';
import { RunStore } from '../../ledger/run-store';
import { NULL_RUN_SINK } from '../../runner/run-sink';
import { RunnerService, type RunState } from '../../runner/runner.service';
import { SudoService } from '../../sudo/sudo.service';
import { readSnapshot } from '../applied-snapshot';
import {
  OsRestartLauncher,
  RESTART_LAUNCH_ORDER,
  type LaunchHost,
  type LaunchResult,
  type RestartLauncher,
} from '../restart-launcher';
import {
  readRestartMarker,
  RestartLauncherKindSchema,
  RestartPhaseSchema,
  restartVerdict,
  RestartWipeSchema,
  RUNNER_START_GRACE_MS,
  type RestartJob,
  type RestartMarker,
} from '../restart-marker';
import { restartStatus, StackRestartService } from '../stack-restart.service';

const { spawnMock, execFileMock } = vi.hoisted(() => ({ spawnMock: vi.fn(), execFileMock: vi.fn() }));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: spawnMock,
  execFile: execFileMock,
}));

const unreachableSocket = () =>
  execFileMock.mockImplementation(
    (_bin: string, _args: string[], _opts: object, cb: (e: Error | null) => void) => void cb(new Error('no server')),
  );
const liveSocket = () =>
  execFileMock.mockImplementation(
    (_bin: string, _args: string[], _opts: object, cb: (e: Error | null, out: object) => void) =>
      void cb(null, { stdout: '{}', stderr: '' }),
  );

let stateDir: string;
let runtimeDir: string;

function fakeLauncher(impl?: (job: RestartJob) => Promise<{ launcher: 'fork'; pid: number | null }>) {
  const launch = vi.fn(impl ?? (async () => ({ launcher: 'fork' as const, pid: process.pid })));
  const launcher: RestartLauncher = { launch };
  return { launcher, launch };
}

function makeService(launcher: RestartLauncher = fakeLauncher().launcher) {
  const sudo = new SudoService();
  vi.spyOn(sudo, 'preflight').mockResolvedValue({ ok: true });
  const runner = new RunnerService(NULL_RUN_SINK);
  const ledger = { finalizeFromMarker: vi.fn(() => true) };
  return { svc: new StackRestartService(sudo, runner, launcher, ledger), sudo, runner, ledger };
}

const newRun = (runner: RunnerService, opId: string): RunState =>
  runner.create({ section: 'stack', opId, label: opId });

const markerFile = (): string => join(stateDir, 'lab-restart.json');

function recordByRunner(patch: Partial<RestartMarker>): void {
  writeFileSync(markerFile(), JSON.stringify({ ...readRestartMarker(), ...patch }));
}

beforeEach(() => {
  spawnMock.mockReset();
  execFileMock.mockReset();
  unreachableSocket();
  stateDir = mkdtempSync(join(tmpdir(), 'lab-restart-state-'));
  runtimeDir = join(mkdtempSync(join(tmpdir(), 'lab-restart-rt-')), 'devenv-self');
  mkdirSync(runtimeDir, { recursive: true });
  vi.stubEnv('DEVENV_STATE', stateDir);
  vi.stubEnv('DEVENV_ROOT', mkdtempSync(join(tmpdir(), 'lab-restart-root-')));
  vi.stubEnv('DEVENV_RUNTIME', runtimeDir);
  vi.stubEnv('PC_SOCKET_PATH', join(runtimeDir, 'pc.sock'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type ExecCall = { cmd: string; args: string[]; opts?: { cwd?: string; detached?: boolean } };

function fakeHost(over: {
  platform: NodeJS.Platform;
  bins: string[];
  results?: (call: ExecCall) => LaunchResult;
}): { host: LaunchHost; calls: ExecCall[] } {
  const calls: ExecCall[] = [];
  const host: LaunchHost = {
    platform: over.platform,
    onPath: (bin) => (over.bins.includes(bin) ? `/bin/${bin}` : null),
    exec: async (cmd, args, opts) => {
      const call = { cmd, args, opts };
      calls.push(call);
      return over.results?.(call) ?? { code: 0, stdout: '777\n', stderr: '' };
    },
  };
  return { host, calls };
}

const JOB: RestartJob = { slot: 3, path: '/state/lab-restart.job', logPath: '/state/lab-restart.log', cwd: '/repo' };

const APPLIES = { classes: APPLY_SATISFIES['rebind-recreate'], captured: { 'fleet.zones.edge.index': '2' } };

describe('OsRestartLauncher', () => {
  it('prefers a service manager over the double fork', () => {
    expect(RESTART_LAUNCH_ORDER[0]).not.toBe('fork');
    expect(RESTART_LAUNCH_ORDER.at(-1)).toBe('fork');
  });

  it('submits the runner to launchd on darwin under the slot label, after clearing a stale one', async () => {
    const { host, calls } = fakeHost({ platform: 'darwin', bins: ['stack-restart', 'launchctl', 'bash'] });

    const launched = await new OsRestartLauncher(host).launch(JOB);

    expect(launched).toEqual({ launcher: 'launchctl', pid: null });
    expect(calls[0]).toMatchObject({ cmd: '/bin/launchctl', args: ['remove', 'hydraos-stack-restart-3'] });
    expect(calls[1].args).toEqual([
      'submit',
      '-l',
      'hydraos-stack-restart-3',
      '-o',
      JOB.logPath,
      '-e',
      JOB.logPath,
      '--',
      '/bin/stack-restart',
      JOB.path,
      'launchctl',
      'hydraos-stack-restart-3',
    ]);
  });

  it('runs the runner as a collected transient user unit on linux', async () => {
    const { host, calls } = fakeHost({ platform: 'linux', bins: ['stack-restart', 'systemd-run', 'bash'] });

    const launched = await new OsRestartLauncher(host).launch(JOB);

    expect(launched).toEqual({ launcher: 'systemd-run', pid: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe('/bin/systemd-run');
    expect(calls[0].args).toEqual(
      expect.arrayContaining(['--user', '--unit=hydraos-stack-restart-3', '--collect', '--property=KillMode=process']),
    );
    expect(calls[0].args.slice(-3)).toEqual(['/bin/stack-restart', JOB.path, 'systemd-run']);
  });

  it('double-forks, detached, when neither service manager is on the host', async () => {
    const { host, calls } = fakeHost({ platform: 'linux', bins: ['stack-restart', 'bash'] });

    const launched = await new OsRestartLauncher(host).launch(JOB);

    expect(launched).toEqual({ launcher: 'fork', pid: 777 });
    expect(calls[0].cmd).toBe('/bin/bash');
    expect(calls[0].args[1]).toContain('& echo "$!"');
    expect(calls[0].args.slice(-3)).toEqual(['/bin/stack-restart', JOB.path, 'fork']);
    expect(calls[0].opts).toEqual({ cwd: JOB.cwd, detached: true });
  });

  it('never tries launchctl off darwin or systemd-run off linux', async () => {
    const { host, calls } = fakeHost({ platform: 'freebsd', bins: ['stack-restart', 'launchctl', 'systemd-run', 'bash'] });

    expect((await new OsRestartLauncher(host).launch(JOB)).launcher).toBe('fork');
    expect(calls.map((c) => c.cmd)).toEqual(['/bin/bash']);
  });

  it('falls through to the double fork when the user manager refuses the unit', async () => {
    const { host, calls } = fakeHost({
      platform: 'linux',
      bins: ['stack-restart', 'systemd-run', 'bash'],
      results: (call) =>
        call.cmd === '/bin/systemd-run'
          ? { code: 1, stdout: '', stderr: 'Failed to connect to bus' }
          : { code: 0, stdout: '888\n', stderr: '' },
    });

    expect(await new OsRestartLauncher(host).launch(JOB)).toEqual({ launcher: 'fork', pid: 888 });
    expect(calls.map((c) => c.cmd)).toEqual(['/bin/systemd-run', '/bin/bash']);
  });

  it('names every launcher it passed over when none can start the runner', async () => {
    const { host } = fakeHost({
      platform: 'darwin',
      bins: ['stack-restart', 'launchctl', 'bash'],
      results: () => ({ code: 5, stdout: '', stderr: 'nope' }),
    });

    await expect(new OsRestartLauncher(host).launch(JOB)).rejects.toThrow(/launchctl: .*exited 5.*fork: .*exited 5/);
  });

  it('refuses to launch anything when stack-restart is not on PATH', async () => {
    const { host, calls } = fakeHost({ platform: 'darwin', bins: ['launchctl', 'bash'] });

    await expect(new OsRestartLauncher(host).launch(JOB)).rejects.toThrow(/stack-restart is not on PATH/);
    expect(calls).toHaveLength(0);
  });
});

describe('StackRestartService — launch', () => {
  it('hands the launcher a job file and never spawns a shell itself', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);

    await svc.restartStackDetached(newRun(runner, 'reset'), { reason: 'r', wipe: 'stack-reset' });

    expect(spawnMock).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledTimes(1);
    const job = launch.mock.calls[0][0];
    expect(job.path).toBe(join(stateDir, 'lab-restart.job'));
    expect(job.logPath).toBe(join(stateDir, 'lab-restart.log'));
    expect(job.cwd).toBe(process.env.DEVENV_ROOT);
  });

  it('writes a 0600 job that carries the wipe, the marker, the run id and the lab environment', async () => {
    vi.stubEnv('DEVENV_PROFILE', "/nix/it's quoted");
    let body = '';
    let mode = 0;
    const { launcher } = fakeLauncher(async (job) => {
      body = readFileSync(job.path, 'utf8');
      mode = statSync(job.path).mode & 0o777;
      return { launcher: 'fork', pid: 1 };
    });
    const { svc, runner } = makeService(launcher);
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-wipe-data' });

    expect(mode).toBe(0o600);
    expect(body).toContain("export LAB_RESTART_WIPE='stack-wipe-data'\n");
    expect(body).toContain(`export LAB_RESTART_MARKER='${markerFile()}'\n`);
    expect(body).toContain(`export LAB_RESTART_RUN_ID='${run.runId}'\n`);
    expect(body).toContain(`export DEVENV_STATE='${stateDir}'\n`);
    expect(body).toContain(`export DEVENV_PROFILE='/nix/it'\\''s quoted'\n`);
  });

  it('writes the marker before the launch', async () => {
    let markerAtLaunch: RestartMarker | null = null;
    const { launcher } = fakeLauncher(async () => {
      markerAtLaunch = readRestartMarker();
      return { launcher: 'fork', pid: 1 };
    });
    const { svc, runner } = makeService(launcher);
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'reinit (nuke + rebuild)', wipe: 'stack-wipe-data' });

    expect(markerAtLaunch).toMatchObject({
      opId: 'reinit',
      runId: run.runId,
      reason: 'reinit (nuke + rebuild)',
      wipe: 'stack-wipe-data',
      logPath: join(stateDir, 'lab-restart.log'),
    });
  });

  it('carries the classes and the overlay the launch captured in the marker, and credits none of them yet', async () => {
    let markerAtLaunch: RestartMarker | null = null;
    const { launcher } = fakeLauncher(async () => {
      markerAtLaunch = readRestartMarker();
      return { launcher: 'fork', pid: 1 };
    });
    const { svc, runner } = makeService(launcher);

    await svc.restartStackDetached(newRun(runner, 'redeploy'), { reason: 'r', applies: APPLIES });

    expect(markerAtLaunch).toMatchObject({ applies: APPLIES });
    expect(readSnapshot()).toBeNull();
  });

  it('names the launcher in the run log and leaves the run running', async () => {
    const { svc, runner } = makeService();
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'reinit', wipe: 'stack-wipe-data' });

    expect(run.status).toBe('running');
    expect(run.lines.join('')).toContain(`restart runner started via fork (pid ${process.pid})`);
    expect(run.lines.join('')).toContain('stack-wipe-data, then stack-up');
  });

  it('stamps the pid the launcher returns into the marker', async () => {
    const { svc, runner } = makeService(fakeLauncher(async () => ({ launcher: 'fork', pid: 4321 })).launcher);

    await svc.restartStackDetached(newRun(runner, 'reinit'), { reason: 'r', wipe: 'stack-wipe-data' });

    expect(readRestartMarker()?.runnerPid).toBe(4321);
  });

  it('leaves the pid to the runner when the launcher returns none', async () => {
    const { svc, runner } = makeService(fakeLauncher(async () => ({ launcher: 'fork', pid: null })).launcher);

    await svc.restartStackDetached(newRun(runner, 'reinit'), { reason: 'r', wipe: 'stack-wipe-data' });

    expect(readRestartMarker()?.runnerPid).toBeUndefined();
  });

  it('keeps the pid and progress a runner recorded before the stamp', async () => {
    const { launcher } = fakeLauncher(async () => {
      recordByRunner({ runnerPid: 99, phase: 'down' });
      return { launcher: 'fork', pid: 4321 };
    });
    const { svc, runner } = makeService(launcher);

    await svc.restartStackDetached(newRun(runner, 'reinit'), { reason: 'r', wipe: 'stack-wipe-data' });

    expect(readRestartMarker()).toMatchObject({ runnerPid: 99, phase: 'down' });
  });

  it('finalizes 1, clears the marker and the job, and re-arms the caller when the launch fails', async () => {
    const { launcher } = fakeLauncher(async () => {
      throw new Error('no launcher could start the restart runner');
    });
    const { svc, runner } = makeService(launcher);
    const onLaunchFailure = vi.fn();
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-wipe-data', onLaunchFailure });

    expect(run.status).toBe('failed');
    expect(run.lines.join('')).toMatch(/failed to launch the full stack restart: no launcher/);
    expect(existsSync(markerFile())).toBe(false);
    expect(existsSync(join(stateDir, 'lab-restart.job'))).toBe(false);
    expect(onLaunchFailure).toHaveBeenCalledTimes(1);
  });

  it('fails the launch when there is no state dir for the runner to report through', async () => {
    vi.stubEnv('DEVENV_STATE', '');
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-wipe-data' });

    expect(launch).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
    expect(run.lines.join('')).toMatch(/DEVENV_STATE is unset/);
  });
});

describe('StackRestartService — refusals', () => {
  it('refuses when sudo -n is unavailable, without launching', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner, sudo } = makeService(launcher);
    vi.mocked(sudo.preflight).mockResolvedValue({ ok: false, reason: 'sudo -n is unavailable' });
    const run = newRun(runner, 'reinit');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-wipe-data' });

    expect(launch).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
    expect(run.lines.join('')).toMatch(/pre-flight failed: sudo -n is unavailable/);
  });

  it('rejects a concurrent call while a restart is in flight', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    await svc.restartStackDetached(newRun(runner, 'reinit'), { reason: 'r', wipe: 'stack-wipe-data' });
    const second = newRun(runner, 'reset');

    await svc.restartStackDetached(second, { reason: 'r', wipe: 'stack-reset' });

    expect(launch).toHaveBeenCalledTimes(1);
    expect(second.status).toBe('failed');
    expect(second.lines.join('')).toMatch(/already in flight/);
  });

  it('refuses while a runner a previous lab process launched is still alive', async () => {
    const { launcher, launch } = fakeLauncher();
    writeFileSync(
      markerFile(),
      JSON.stringify({
        opId: 'reinit',
        runId: 'earlier',
        reason: 'reinit',
        startedAt: Date.now(),
        logPath: '/log',
        runnerPid: process.pid,
        phase: 'up',
      }),
    );
    const { svc, runner } = makeService(launcher);
    const run = newRun(runner, 'reset');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-reset' });

    expect(launch).not.toHaveBeenCalled();
    expect(run.lines.join('')).toMatch(/already in flight/);
  });

  it('does not launch behind a cancelled run', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    const run = newRun(runner, 'reinit');
    run.cancelled = true;
    runner.finalize(run, null);

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-wipe-data' });

    expect(launch).not.toHaveBeenCalled();
    expect(run.status).toBe('cancelled');
  });

  it('refuses a reset while a sibling checkout answers on its own socket', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    const sibling = join(runtimeDir, '..', 'devenv-other');
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(sibling, 'pc.sock'), '');
    liveSocket();
    const run = newRun(runner, 'reset');

    await svc.restartStackDetached(run, { reason: 'r', wipe: 'stack-reset' });

    expect(launch).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
    expect(run.lines.join('')).toMatch(/another checkout's stack is live/);
  });

  it('proceeds for a reinit even with a live sibling — it wipes nothing host-global', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    const sibling = join(runtimeDir, '..', 'devenv-other');
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(sibling, 'pc.sock'), '');
    liveSocket();

    await svc.restartStackDetached(newRun(runner, 'reinit'), { reason: 'r', wipe: 'stack-wipe-data' });

    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('never mistakes its own live socket for a sibling', async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner } = makeService(launcher);
    writeFileSync(join(runtimeDir, 'pc.sock'), '');
    liveSocket();

    await svc.restartStackDetached(newRun(runner, 'purge'), { reason: 'r', wipe: 'stack-purge' });

    expect(launch).toHaveBeenCalledTimes(1);
  });
});

describe('restart marker', () => {
  const base = { opId: 'reinit', runId: 'r1', reason: 'reinit', startedAt: 1, logPath: '/log' };

  it('parses the fields the runner records', () => {
    writeFileSync(
      markerFile(),
      JSON.stringify({ ...base, phase: 'reconcile', runnerPid: 42, exitCode: 0, launcher: 'systemd-run' }),
    );

    expect(readRestartMarker()).toMatchObject({ phase: 'reconcile', runnerPid: 42, exitCode: 0, launcher: 'systemd-run' });
  });

  it('rejects a phase the runner never writes', () => {
    writeFileSync(markerFile(), JSON.stringify({ ...base, phase: 'teardown' }));

    expect(readRestartMarker()).toBeNull();
  });

  it('judges a live runner running and a dead one done in the phase it died in', () => {
    expect(restartVerdict({ ...base, runnerPid: 42, phase: 'up' }, () => true)).toEqual({ state: 'running' });
    expect(restartVerdict({ ...base, runnerPid: 42, phase: 'wipe' }, () => false)).toMatchObject({
      state: 'done',
      exitCode: null,
      note: expect.stringContaining('died in phase wipe'),
    });
  });

  it('keeps a runner that has not recorded its pid yet running inside the start grace', () => {
    expect(restartVerdict({ ...base, startedAt: Date.now() }, () => false)).toEqual({ state: 'running' });
  });

  it('judges a runner that recorded no pid and no phase past the start grace never started, and retires it', () => {
    const startedAt = Date.now() - RUNNER_START_GRACE_MS - 1_000;

    expect(restartVerdict({ ...base, startedAt }, () => true)).toEqual({
      state: 'done',
      exitCode: null,
      note: expect.stringContaining('never started'),
      retire: true,
    });
  });
});

describe('stack-restart-runner.sh and the marker schema', () => {
  const runner = readFileSync(join(process.cwd(), '..', '..', 'devenv', 'scripts', 'stack-restart-runner.sh'), 'utf8');

  const caseArms = new Set(
    [...runner.matchAll(/^([a-z][a-z| -]*)\)(?: ;;)?$/gm)].flatMap((m) => m[1].split(' | ').map((s) => s.trim())),
  );

  it.each(RestartPhaseSchema.options)('enters the %s phase the schema accepts', (phase) => {
    expect(runner).toContain(`enter ${phase}\n`);
  });

  it.each(RestartWipeSchema.options)('has a chain for the %s wipe', (wipe) => {
    expect(caseArms).toContain(wipe);
  });

  it.each(RestartLauncherKindSchema.options)('accepts the %s launcher', (kind) => {
    expect(caseArms).toContain(kind);
  });
});

describe('StackRestartService — restart state', () => {
  const launched = async () => {
    const { svc, runner } = makeService();
    await svc.restartStackDetached(newRun(runner, 'purge'), { reason: 'purge', wipe: 'stack-purge' });
    return svc;
  };

  it('reports idle with no marker', () => {
    expect(makeService().svc.restartState()).toEqual({ status: 'idle' });
  });

  it('reports the pending restart with its reason and log path', async () => {
    const svc = await launched();

    expect(svc.restartState()).toMatchObject({
      status: 'pending',
      opId: 'purge',
      reason: 'purge',
      logPath: join(stateDir, 'lab-restart.log'),
    });
  });

  it('ignores a malformed marker rather than reporting a half-read restart', () => {
    writeFileSync(markerFile(), '{"opId":');

    expect(makeService().svc.restartState()).toEqual({ status: 'idle' });
  });

  it('never reads a leftover .exit sidecar as a completion', async () => {
    const svc = await launched();
    writeFileSync(join(stateDir, 'lab-restart.exit'), '0\n');

    expect(svc.restartState().status).toBe('pending');
  });

  it('reports a non-zero runner exit as failed, with the log path', async () => {
    const svc = await launched();
    recordByRunner({ phase: 'wipe', exitCode: 2 });

    expect(svc.restartState()).toMatchObject({ status: 'failed', logPath: join(stateDir, 'lab-restart.log') });
  });

  it('reports a runner that died without an exit as failed, not pending', async () => {
    const svc = await launched();
    recordByRunner({ phase: 'down', runnerPid: 2_147_483_646 });

    expect(svc.restartState().status).toBe('failed');
  });
});

describe('restartStatus', () => {
  const done = (exitCode: number | null) => ({ state: 'done' as const, exitCode, note: '', retire: false });
  const running = { state: 'running' as const };

  it('is idle only for a clean completion, and failed for anything else that finished', () => {
    expect(restartStatus(done(0), 1_000)).toBe('idle');
    expect(restartStatus(done(1), 1_000)).toBe('failed');
    expect(restartStatus(done(null), 1_000)).toBe('failed');
    expect(restartStatus(done(2), RESTART_STALE_AFTER_MS + 60_000)).toBe('failed');
  });

  it('never returns a status that hides a failure behind an age check', () => {
    expect(restartStatus(done(1), 0)).toBe('failed');
    expect(restartStatus(running, 0)).toBe('pending');
    expect(restartStatus(running, RESTART_STALE_AFTER_MS + 60_000)).toBe('stale');
  });
});

const sweep = (svc: StackRestartService): void => (svc as unknown as { sweepMarker: () => void }).sweepMarker();

describe('StackRestartService — marker sweeper', () => {
  const setup = async () => {
    const { launcher, launch } = fakeLauncher();
    const { svc, runner, ledger } = makeService(launcher);
    const first = newRun(runner, 'reinit');
    await svc.restartStackDetached(first, { reason: 'reinit', wipe: 'stack-wipe-data', applies: APPLIES });
    launch.mockClear();
    const secondAttempt = async (): Promise<RunState> => {
      const run = newRun(runner, 'reinit');
      await svc.restartStackDetached(run, { reason: 'reinit', wipe: 'stack-wipe-data' });
      return run;
    };
    return { svc, launch, secondAttempt, first, runner, ledger };
  };

  it('finalizes the run it launched from the runner exit when this lab survived the restart', async () => {
    const { svc, first, ledger } = await setup();
    recordByRunner({ phase: 'reconcile', exitCode: 0 });

    sweep(svc);

    expect(first.status).toBe('passed');
    expect(first.lines.join('')).toContain('stack restart completed');
    expect(ledger.finalizeFromMarker).not.toHaveBeenCalled();
  });

  it('credits the classes the launch captured once the surviving run passes', async () => {
    const { svc, first } = await setup();
    recordByRunner({ phase: 'reconcile', exitCode: 0 });

    sweep(svc);

    expect(readSnapshot()?.byClass['zone-seed']?.runId).toBe(first.runId);
    expect(readSnapshot()?.byClass['rebind-recreate']?.runId).toBe(first.runId);
  });

  it.each([
    ['a non-zero runner exit', { phase: 'wipe' as const, exitCode: 2 }],
    ['a dead runner', { phase: 'down' as const, runnerPid: 2_147_483_646 }],
  ])('credits nothing for the surviving run after %s', async (_what, over) => {
    const { svc, first } = await setup();
    recordByRunner(over);

    sweep(svc);

    expect(first.status).toBe('failed');
    expect(readSnapshot()).toBeNull();
  });

  it('fails the surviving run with the phase the runner stopped in', async () => {
    const { svc, first } = await setup();
    recordByRunner({ phase: 'wipe', exitCode: 2 });

    sweep(svc);

    expect(first.status).toBe('failed');
    expect(first.exitCode).toBe(2);
    expect(first.lines.join('')).toContain('failed in phase wipe');
  });

  it('hands the ledger a run this lab no longer holds in memory, once per failure', async () => {
    const { svc, first, runner, ledger } = await setup();
    runner.remove(first.runId);
    recordByRunner({ phase: 'up', exitCode: 3 });

    sweep(svc);
    sweep(svc);

    expect(ledger.finalizeFromMarker).toHaveBeenCalledTimes(1);
    expect(ledger.finalizeFromMarker.mock.calls[0]).toEqual([
      expect.objectContaining({ runId: first.runId }),
      expect.objectContaining({ state: 'done', exitCode: 3 }),
    ]);
  });

  it('does not clear the marker or release the latch in the pre-teardown window', async () => {
    const { svc, launch, secondAttempt } = await setup();
    recordByRunner({ runnerPid: process.pid, phase: 'down' });

    sweep(svc);

    expect(svc.restartState().status).toBe('pending');
    expect((await secondAttempt()).status).toBe('failed');
    expect(launch).not.toHaveBeenCalled();
  });

  it('keeps holding the latch across many sweeps while the runner has not reported', async () => {
    const { svc, secondAttempt } = await setup();

    for (let i = 0; i < 20; i++) sweep(svc);

    expect(svc.restartState().status).toBe('pending');
    expect((await secondAttempt()).lines.join('')).toMatch(/already in flight/);
  });

  it('retires the marker and releases the latch on a clean runner exit', async () => {
    const { svc, launch, secondAttempt } = await setup();
    recordByRunner({ phase: 'reconcile', exitCode: 0 });

    sweep(svc);

    expect(svc.restartState()).toEqual({ status: 'idle' });
    expect(existsSync(markerFile())).toBe(false);
    expect((await secondAttempt()).status).toBe('running');
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('retires the marker of a runner that died without recording an exit', async () => {
    const { svc } = await setup();
    recordByRunner({ phase: 'down', runnerPid: 2_147_483_646 });

    sweep(svc);

    expect(existsSync(markerFile())).toBe(false);
  });

  it('keeps a failure reportable but releases the latch so a retry is possible', async () => {
    const { svc, launch, secondAttempt } = await setup();
    recordByRunner({ phase: 'up', exitCode: 3 });

    sweep(svc);

    expect(svc.restartState().status).toBe('failed');
    expect(existsSync(markerFile())).toBe(true);
    expect((await secondAttempt()).status).toBe('running');
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('supersedes a recorded failure when the retry writes its own marker', async () => {
    const { svc, secondAttempt } = await setup();
    recordByRunner({ phase: 'up', exitCode: 3 });
    sweep(svc);

    await secondAttempt();

    expect(svc.restartState().status).toBe('pending');
    expect(readRestartMarker()?.exitCode).toBeUndefined();
  });

  it('settles a second failed restart in the same lab process', async () => {
    const { svc, first, secondAttempt } = await setup();
    recordByRunner({ phase: 'up', exitCode: 3 });
    sweep(svc);
    const second = await secondAttempt();
    recordByRunner({ phase: 'wipe', exitCode: 2 });

    sweep(svc);

    expect(first.status).toBe('failed');
    expect(second.runId).not.toBe(first.runId);
    expect(second.status).toBe('failed');
    expect(second.exitCode).toBe(2);
  });

  it('abandons a marker whose runner never reported, only past the age floor', async () => {
    const { svc } = await setup();

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + RESTART_STALE_AFTER_MS + 60_000 });
    try {
      sweep(svc);
      expect(svc.restartState().status).toBe('stale');
    } finally {
      vi.useRealTimers();
    }

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * 60 * 60 * 1000 });
    try {
      sweep(svc);
      expect(svc.restartState()).toEqual({ status: 'idle' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails the run of a runner that never started and releases the latch once the start grace passes', async () => {
    const { launcher, launch } = fakeLauncher(async () => ({ launcher: 'fork', pid: null }));
    const { svc, runner } = makeService(launcher);
    const first = newRun(runner, 'reinit');
    await svc.restartStackDetached(first, { reason: 'reinit', wipe: 'stack-wipe-data', applies: APPLIES });
    const second = newRun(runner, 'reinit');

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + RUNNER_START_GRACE_MS + 1_000 });
    try {
      sweep(svc);
      await svc.restartStackDetached(second, { reason: 'reinit', wipe: 'stack-wipe-data' });
    } finally {
      vi.useRealTimers();
    }

    expect(first.status).toBe('failed');
    expect(first.lines.join('')).toMatch(/never started/);
    expect(readSnapshot()).toBeNull();
    expect(second.status).toBe('running');
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('fails the surviving run of a runner still alive past the abandon floor, naming it and the phase', async () => {
    const { svc, first, ledger } = await setup();
    recordByRunner({ runnerPid: process.pid, phase: 'up' });

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * 60 * 60 * 1000 });
    try {
      sweep(svc);
    } finally {
      vi.useRealTimers();
    }

    expect(first.status).toBe('failed');
    expect(first.lines.join('')).toMatch(/still running after 6h in phase up/);
    expect(ledger.finalizeFromMarker).not.toHaveBeenCalled();
    expect(existsSync(markerFile())).toBe(false);
  });
});

describe('StackRestartService — abandoning a runner the ledger holds', () => {
  let logs: RunLogStore;
  let ledger: RunLedgerService;

  beforeEach(() => {
    vi.stubEnv('LOCAL_STATE', stateDir);
    logs = new RunLogStore();
    ledger = new RunLedgerService(new RunStore(), logs);
  });

  afterEach(() => {
    closeDb();
  });

  it('fails the ledger row of a runner still alive past the abandon floor, and boot leaves it failed', async () => {
    insertRunRow({
      run_id: 'restart-1',
      section: 'stack',
      op_id: 'reslot',
      label: 'reslot',
      status: 'running',
      node_index: null,
      started_at: Date.now(),
      finished_at: null,
      exit_code: null,
      pid: null,
      origin_ip: null,
      origin_loopback: null,
      origin_token: null,
    });
    writeFileSync(
      markerFile(),
      JSON.stringify({
        opId: 'reslot',
        runId: 'restart-1',
        reason: 'reslot',
        startedAt: Date.now(),
        logPath: '/state/lab-restart.log',
        runnerPid: process.pid,
        phase: 'reconcile',
      }),
    );
    const sudo = new SudoService();
    const svc = new StackRestartService(sudo, new RunnerService(NULL_RUN_SINK), fakeLauncher().launcher, ledger);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * 60 * 60 * 1000 });
    try {
      sweep(svc);
    } finally {
      vi.useRealTimers();
    }

    expect(getRunRow('restart-1')).toMatchObject({ status: 'failed', exit_code: null });
    expect(existsSync(markerFile())).toBe(false);
    expect(ledger.reconcileOnBoot()).toBe(0);
    expect(getRunRow('restart-1')?.status).toBe('failed');
    await logs.onApplicationShutdown();
    expect(logs.read('restart-1')).toContain('still running after 6h in phase reconcile');
  });

  const ledgerRow = () =>
    insertRunRow({
      run_id: 'restart-2',
      section: 'stack',
      op_id: 'redeploy',
      label: 'redeploy',
      status: 'running',
      node_index: null,
      started_at: Date.now(),
      finished_at: null,
      exit_code: null,
      pid: null,
      origin_ip: null,
      origin_loopback: null,
      origin_token: null,
    });

  const launchedMarker = (over: Partial<RestartMarker>) =>
    writeFileSync(
      markerFile(),
      JSON.stringify({
        opId: 'redeploy',
        runId: 'restart-2',
        reason: 'rebind-recreate pending',
        startedAt: Date.now(),
        logPath: '/state/lab-restart.log',
        applies: APPLIES,
        ...over,
      }),
    );

  it('credits the captured classes from the sweep of a restarted lab, only once the runner passes', () => {
    ledgerRow();
    launchedMarker({ runnerPid: process.pid, phase: 'up' });
    const svc = new StackRestartService(new SudoService(), new RunnerService(NULL_RUN_SINK), fakeLauncher().launcher, ledger);

    sweep(svc);
    expect(readSnapshot()).toBeNull();
    expect(getRunRow('restart-2')?.status).toBe('running');

    recordByRunner({ phase: 'reconcile', exitCode: 0 });
    sweep(svc);

    expect(getRunRow('restart-2')).toMatchObject({ status: 'passed', exit_code: 0 });
    expect(readSnapshot()?.byClass['zone-seed']?.runId).toBe('restart-2');
  });

  it('credits nothing from the sweep of a restarted lab when the runner failed', () => {
    ledgerRow();
    launchedMarker({ runnerPid: process.pid, phase: 'up', exitCode: 4 });
    const svc = new StackRestartService(new SudoService(), new RunnerService(NULL_RUN_SINK), fakeLauncher().launcher, ledger);

    sweep(svc);

    expect(getRunRow('restart-2')?.status).toBe('failed');
    expect(readSnapshot()).toBeNull();
  });
});
