import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../exec')>();
  return { ...actual, run: vi.fn() };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: vi.fn(actual.writeFile),
    mkdir: vi.fn(actual.mkdir),
    rm: vi.fn(actual.rm),
  };
});

import type { OperationInput, StepResult } from '@repo/bridge-agent-protocol';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatchContext } from '../../../dispatch/context';
import {
  clearOperationsForTests,
  getHandler,
  registerOperation,
  type HandlerContext,
} from '../../../dispatch/registry';
import { CommandAborted, CommandTimeout, run, type RunOptions, type RunResult } from '../../../exec';
import { _configureStackForTesting, _resetStackForTesting, registerStackOperations } from '../run-step';

const runMock = vi.mocked(run);
const writeFileMock = vi.mocked(writeFile);
const mkdirMock = vi.mocked(mkdir);
const rmMock = vi.mocked(rm);

type Input = OperationInput<'stack.runStep'>;

let base: string;
let runRoot: string;
let procRoot: string;
let target: string;
let mounted: Set<string>;
let stuckMounts: Set<string>;
let events: string[];
let killed: number[];
let payload: (args: readonly string[], opts: RunOptions | undefined) => Promise<RunResult>;
let mountsRun: boolean;
let unmountSignals: boolean[];

const ok = (exit_code = 0): RunResult => ({ exit_code, stdout: '', stderr: '', duration_ms: 1 });

function makeCtx(work_id: string, signal: AbortSignal = new AbortController().signal): HandlerContext {
  return {
    work_id,
    job_id: 'job',
    signal,
    resultDelivered: Promise.resolve(),
    reportProgress: () => undefined,
    emit: async () => undefined,
  };
}

function chrootInput(step: Partial<Input['step']> = {}): Input {
  return {
    mode: 'chroot',
    target_path: target,
    timeout_s: 30,
    step: {
      dispatch_id: 'd-1',
      stack: 'rke2',
      role: 'server',
      step: 'write-config',
      host_id: 'h-1',
      executor: 'bash',
      scope: 'PER_HOST',
      command: 'exit 0',
      inputs: [],
      outputs: [],
      teardown: false,
      context: {},
      ...step,
    },
  };
}

async function runStep(input: Input, ctx: HandlerContext = makeCtx(`w-${Math.random()}`)): Promise<StepResult> {
  const reg = getHandler('stack.runStep');
  if (!reg) throw new Error('stack.runStep not registered');
  return reg.output.parse(await reg.handler(input, ctx));
}

function sha(workId: string): string {
  return createHash('sha256').update(workId).digest('hex');
}

function writtenPaths(): string[] {
  return [...writeFileMock.mock.calls, ...mkdirMock.mock.calls].map(([p]) => String(p));
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'stack-chroot-'));
  runRoot = join(base, 'run');
  procRoot = join(base, 'proc');
  target = join(base, 'target');
  await mkdir(join(target, 'usr', 'bin'), { recursive: true });
  await writeFile(join(target, 'usr', 'bin', 'env'), '');
  await mkdir(procRoot);
  await mkdir(join(procRoot, '1'));
  await symlink('/', join(procRoot, '1', 'root'));

  mounted = new Set([target]);
  stuckMounts = new Set();
  events = [];
  killed = [];
  mountsRun = true;
  unmountSignals = [];
  payload = async () => ok(0);

  runMock.mockReset();
  runMock.mockImplementation(async (cmd, args = [], opts) => {
    if (cmd === 'mountpoint') return ok(mounted.has(args[1] ?? '') ? 0 : 1);
    if (cmd === '/usr/sbin/chroot' && args[1] === '/bin/sync') {
      events.push('sync');
      return ok(0);
    }
    if (cmd === '/usr/sbin/chroot' && args[1] === '/bin/bash') {
      events.push('payload');
      return payload(args, opts);
    }
    throw new Error(`unexpected command ${cmd}`);
  });

  clearOperationsForTests();
  registerOperation('deploy.mountChroot', async ({ target_path }) => {
    events.push('mount');
    const points = [`${target_path}/dev`, `${target_path}/proc`, ...(mountsRun ? [`${target_path}/run`] : [])];
    for (const p of points) mounted.add(p);
    return { mounted_points: points };
  });
  registerOperation('deploy.unmountChroot', async ({ target_path }, ctx) => {
    events.push('unmount');
    unmountSignals.push(ctx.signal.aborted || dispatchContext.getStore()?.signal.aborted === true);
    const unmounted: string[] = [];
    for (const p of [...mounted]) {
      if (p.startsWith(`${target_path}/`) && !stuckMounts.has(p)) {
        mounted.delete(p);
        unmounted.push(p);
      }
    }
    return { unmounted };
  });

  _resetStackForTesting();
  _configureStackForTesting({
    runRoot,
    procRoot,
    reapDeadlineMs: 300,
    kill: (pid) => {
      events.push(`kill:${pid}`);
      killed.push(pid);
    },
  });
  registerStackOperations({ deviceId: 'dev-1', stacksEnabled: true });

  writeFileMock.mockClear();
  mkdirMock.mockClear();
  rmMock.mockClear();
  const realRm = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).rm;
  rmMock.mockImplementation(async (p, opts) => {
    if (String(p).startsWith(join(runRoot, 'brokkr-stack') + '/')) events.push('rm');
    return realRm(p, opts);
  });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('stack.runStep chroot teardown order', () => {
  it('mounts, runs, syncs, removes the workdir, then unmounts', async () => {
    const workId = 'w-order';
    const result = await runStep(chrootInput(), makeCtx(workId));
    expect(result).toMatchObject({ outcome: 'exited', exit_code: 0, warnings: [] });
    expect(events).toEqual(['mount', 'rm', 'payload', 'sync', 'rm', 'unmount']);
    expect(rmMock.mock.calls.map(([p]) => String(p))).toContain(join(runRoot, 'brokkr-stack', sha(workId)));
    expect([...mounted]).toEqual([target]);
  });

  it('runs the payload as chroot argv of paths only, with secrets only in env', async () => {
    const workId = 'w-argv';
    await runStep(chrootInput({ inputs: [{ name: 'token', secret: true, value: 'K10-secret' }] }), makeCtx(workId));
    const call = runMock.mock.calls.find(([cmd, args]) => cmd === '/usr/sbin/chroot' && args?.[1] === '/bin/bash');
    expect(call?.[1]).toEqual([target, '/bin/bash', join(runRoot, 'brokkr-stack', sha(workId), 'payload', 'entrypoint.sh')]);
    expect(JSON.stringify(call?.[1])).not.toContain('K10-secret');
    expect(call?.[2]?.env?.['BROKKR_INPUT_TOKEN']).toBe('K10-secret');
    expect(call?.[2]?.env?.['BROKKR_MODE']).toBe('chroot');
    expect(call?.[2]?.cwd).toBeUndefined();
  });

  it('still syncs, removes and unmounts after a timeout', async () => {
    payload = async () => {
      throw new CommandTimeout('chroot', 30_000);
    };
    const result = await runStep(chrootInput());
    expect(result).toMatchObject({ outcome: 'exited', exit_code: 124, reason: 'timeout' });
    expect(events).toEqual(['mount', 'rm', 'payload', 'sync', 'rm', 'unmount']);
  });

  it('still tears down after an abort and marks the step aborted', async () => {
    const workId = 'w-abort';
    payload = async () => {
      throw new CommandAborted('chroot');
    };
    await expect(runStep(chrootInput(), makeCtx(workId))).rejects.toBeInstanceOf(CommandAborted);
    expect(events).toEqual(['mount', 'rm', 'payload', 'sync', 'rm', 'unmount']);
    expect((await readFile(join(runRoot, 'brokkr-stack-markers', sha(workId)), 'utf-8')).trim()).toBe('aborted');
  });

  it('tears down even when the dispatch signal is already aborted', async () => {
    const ac = new AbortController();
    payload = async () => {
      ac.abort();
      throw new CommandAborted('chroot');
    };
    await expect(
      dispatchContext.run({ signal: ac.signal, operation: 'stack.runStep' }, () =>
        runStep(chrootInput(), makeCtx('w-aborted-signal', ac.signal)),
      ),
    ).rejects.toBeInstanceOf(CommandAborted);
    expect(events).toContain('unmount');
    expect(unmountSignals).toEqual([false]);
    const syncCall = runMock.mock.calls.find(([cmd, args]) => cmd === '/usr/sbin/chroot' && args?.[1] === '/bin/sync');
    expect(syncCall?.[2]?.signal?.aborted).toBe(false);
  });

  it('reports a nonzero exit raw and maps a missing binary to spawn_failed', async () => {
    payload = async () => ok(255);
    expect(await runStep(chrootInput())).toMatchObject({ outcome: 'exited', exit_code: 255 });
    payload = async () => {
      throw Object.assign(new Error('spawn /usr/sbin/chroot ENOENT'), { code: 'ENOENT' });
    };
    expect(await runStep(chrootInput())).toMatchObject({ outcome: 'setup_failed', reason: 'spawn_failed' });
  });
});

describe('stack.runStep chroot abort', () => {
  it('rethrows an abort that lands during mountChroot, marks it aborted and re-runs on re-dispatch', async () => {
    const workId = 'w-abort-mount';
    const ac = new AbortController();
    ac.abort();
    await expect(runStep(chrootInput(), makeCtx(workId, ac.signal))).rejects.toBeInstanceOf(CommandAborted);
    expect(events).not.toContain('payload');
    expect((await readFile(join(runRoot, 'brokkr-stack-markers', sha(workId)), 'utf-8')).trim()).toBe('aborted');

    const rerun = await runStep(chrootInput(), makeCtx(workId));
    expect(rerun).toMatchObject({ outcome: 'exited', exit_code: 0 });
    expect(events.filter((e) => e === 'payload')).toHaveLength(1);
  });

  it('re-runs a chroot step on re-dispatch after an abort mid-payload', async () => {
    const workId = 'w-abort-rerun';
    payload = async () => {
      throw new CommandAborted('chroot');
    };
    await expect(runStep(chrootInput(), makeCtx(workId))).rejects.toBeInstanceOf(CommandAborted);
    payload = async () => ok(0);
    expect(await runStep(chrootInput(), makeCtx(workId))).toMatchObject({ exit_code: 0 });
    expect(events.filter((e) => e === 'payload')).toHaveLength(2);
  });
});

describe('stack.runStep chroot preconditions', () => {
  it('refuses an unmounted target without calling mountChroot', async () => {
    mounted.delete(target);
    const result = await runStep(chrootInput());
    expect(result).toMatchObject({ outcome: 'setup_failed', reason: 'chroot_unavailable' });
    expect(events).toEqual([]);
    expect(writtenPaths()).toEqual([]);
  });

  it('refuses a target without usr/bin/env', async () => {
    await rm(join(target, 'usr', 'bin', 'env'));
    const result = await runStep(chrootInput());
    expect(result).toMatchObject({ outcome: 'setup_failed', reason: 'chroot_unavailable' });
    expect(events).toEqual([]);
  });

  it('refuses when target/run is not bound after mountChroot and stages nothing', async () => {
    mountsRun = false;
    const result = await runStep(chrootInput());
    expect(result).toMatchObject({ outcome: 'setup_failed', reason: 'chroot_unavailable' });
    expect(events).not.toContain('payload');
    expect(events).toContain('unmount');
    expect(writtenPaths().every((p) => p.startsWith(join(runRoot, 'brokkr-stack-markers')))).toBe(true);
  });
});

describe('stack.runStep chroot residue', () => {
  it('writes only under the live /run stack dirs and nothing under the target', async () => {
    await runStep(
      chrootInput({
        inputs: [{ name: 'token', secret: true, value: 'v' }],
        command: undefined,
        files: [{ path: 'entrypoint.sh', content_base64: Buffer.from('exit 0').toString('base64'), executable: true }],
      }),
      makeCtx('w-r3'),
    );
    const paths = writtenPaths();
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p.startsWith(join(runRoot, 'brokkr-stack') + '/') || p.startsWith(join(runRoot, 'brokkr-stack-markers'))).toBe(
        true,
      );
      expect(p.startsWith(target)).toBe(false);
    }
    expect(existsSync(join(runRoot, 'brokkr-stack', sha('w-r3')))).toBe(false);
  });

  it('turns a workdir removal failure into a warning and keeps the exit code', async () => {
    const workdir = join(runRoot, 'brokkr-stack', sha('w-rm'));
    let calls = 0;
    const realRm = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).rm;
    rmMock.mockImplementation(async (p, opts) => {
      if (p === workdir && ++calls === 2) throw new Error('EBUSY');
      return realRm(p, opts);
    });
    payload = async () => ok(75);
    const result = await runStep(chrootInput(), makeCtx('w-rm'));
    expect(result).toMatchObject({ outcome: 'exited', exit_code: 75 });
    expect(result.warnings).toContain('workdir_cleanup_failed');
  });
});

describe('stack.runStep chroot orphans and mounts', () => {
  async function addProc(pid: string, root: string) {
    await mkdir(join(procRoot, pid));
    await symlink(root, join(procRoot, pid, 'root'));
  }

  it('SIGKILLs target-rooted processes before unmounting and leaves no mounts behind', async () => {
    const realTarget = await realpath(target);
    payload = async () => {
      await addProc('4242', realTarget);
      await addProc('4243', realTarget);
      throw new CommandTimeout('chroot', 1_000);
    };
    _configureStackForTesting({
      kill: (pid) => {
        events.push(`kill:${pid}`);
        killed.push(pid);
        void rm(join(procRoot, String(pid)), { recursive: true, force: true });
      },
    });
    const result = await runStep(chrootInput());
    expect(result).toMatchObject({ exit_code: 124, reason: 'timeout' });
    expect(killed.sort()).toEqual([4242, 4243]);
    expect(killed).not.toContain(1);
    expect(events.indexOf('unmount')).toBeGreaterThan(events.lastIndexOf('kill:4243'));
    expect(existsSync(join(procRoot, '4242'))).toBe(false);
    expect([...mounted]).toEqual([target]);
    expect(result.warnings).toEqual([]);
  });

  it('reports processes that survive the reap deadline', async () => {
    const realTarget = await realpath(target);
    payload = async () => {
      await addProc('4300', realTarget);
      return ok(0);
    };
    _configureStackForTesting({ reapDeadlineMs: 150 });
    const result = await runStep(chrootInput());
    expect(result.warnings).toContain('chroot_orphan_survivor:4300');
    expect(killed).toContain(4300);
  });

  it('flags a mountpoint unmountChroot left behind', async () => {
    stuckMounts.add(`${target}/proc`);
    const result = await runStep(chrootInput());
    expect(result.warnings).toEqual([`chroot_unmount_incomplete:${target}/proc`]);
    expect(result.exit_code).toBe(0);
  });
});
