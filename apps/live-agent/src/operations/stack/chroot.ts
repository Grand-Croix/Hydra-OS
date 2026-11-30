import type { DeviceOperationName, OperationInput, StepResult } from '@repo/zctrl-agent-protocol';
import { readdir, readlink, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { callHandler } from '../../dispatch/call-handler';
import { dispatchContext } from '../../dispatch/context';
import type { HandlerContext } from '../../dispatch/registry';
import { CommandAborted, run } from '../../exec';
import {
  finishMarker,
  removeWorkdir,
  runPayload,
  setupFailed,
  stagePayload,
  writeMarker,
  type RunStepInput,
  type StepPaths,
} from './payload';

export interface ChrootHooks {
  procRoot: string;
  reapDeadlineMs: number;
  kill: (pid: number, signal: NodeJS.Signals) => void;
}

const SYNC_TIMEOUT_MS = 60_000;

async function isMountpoint(path: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const r = await run('mountpoint', ['-q', path], { timeout_ms: 5_000, quiet_nonzero: true, signal });
    return r.exit_code === 0;
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

// Teardown also runs after an abort, so sub-ops get a live signal instead of the dispatch's aborted one.
function subOp<N extends DeviceOperationName>(
  op: N,
  input: OperationInput<N>,
  ctx: HandlerContext,
  signal: AbortSignal,
) {
  return dispatchContext.run({ ...dispatchContext.getStore(), signal }, () =>
    callHandler(op, input, { ...ctx, signal }),
  );
}

async function rootOf(procRoot: string, pid: string): Promise<string | null> {
  try {
    return await readlink(join(procRoot, pid, 'root'));
  } catch {
    return null;
  }
}

async function targetRootedPids(procRoot: string, root: string): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(procRoot);
  } catch {
    return [];
  }
  const pids: string[] = [];
  for (const entry of entries) {
    if (/^\d+$/.test(entry) && (await rootOf(procRoot, entry)) === root) pids.push(entry);
  }
  return pids;
}

// exec.ts signals only the spawned chroot; background children survive it and pin the bind mounts.
async function reapTargetRooted(target: string, hooks: ChrootHooks, warnings: string[]): Promise<void> {
  let root: string;
  try {
    root = await realpath(target);
  } catch {
    return;
  }
  const deadline = Date.now() + hooks.reapDeadlineMs;
  for (;;) {
    const pids = await targetRootedPids(hooks.procRoot, root);
    if (pids.length === 0) return;
    if (Date.now() >= deadline) {
      for (const pid of pids) warnings.push(`chroot_orphan_survivor:${pid}`);
      return;
    }
    for (const pid of pids) {
      if ((await rootOf(hooks.procRoot, pid)) !== root) continue;
      try {
        hooks.kill(Number.parseInt(pid, 10), 'SIGKILL');
      } catch {
        continue;
      }
    }
    await sleep(100);
  }
}

async function syncTarget(target: string, signal: AbortSignal, warnings: string[]): Promise<void> {
  try {
    const r = await run('/usr/sbin/chroot', [target, '/bin/sync'], {
      timeout_ms: SYNC_TIMEOUT_MS,
      quiet_nonzero: true,
      signal,
    });
    if (r.exit_code !== 0) warnings.push('chroot_sync_failed');
  } catch {
    warnings.push('chroot_sync_failed');
  }
}

export async function executeChroot(
  input: RunStepInput,
  target: string,
  ctx: HandlerContext,
  paths: StepPaths,
  opts: { deviceId: string; hooks: ChrootHooks },
): Promise<StepResult> {
  const warnings: string[] = [];
  // mountChroot mkdir -p's under the target, so an unmounted path would litter the Hydra OS Live root.
  if (!(await isMountpoint(target)) || !(await exists(join(target, 'usr', 'bin', 'env')))) {
    return setupFailed('chroot_unavailable', warnings);
  }

  await writeMarker(paths.marker, 'started');
  const teardownSignal = new AbortController().signal;
  let mounted: string[] = [];
  let aborted = false;
  // Teardown warnings land in the returned result, which shares this array.
  try {
    try {
      mounted = (await subOp('deploy.mountChroot', { target_path: target }, ctx, ctx.signal)).mounted_points;
    } catch (error) {
      if (error instanceof CommandAborted || ctx.signal.aborted) throw new CommandAborted('deploy.mountChroot');
      return setupFailed('chroot_unavailable', warnings);
    }
    // The workdir lives on the live /run; without the bind the payload path would resolve on the target disk.
    if (!(await isMountpoint(join(target, 'run')))) return setupFailed('chroot_unavailable', warnings);
    if (!(await stagePayload(paths.wd, input, warnings))) return setupFailed('workdir_failed', warnings);
    return await runPayload('/usr/sbin/chroot', [target, '/bin/bash', paths.wd.entrypoint], input, paths.wd, ctx, {
      deviceId: opts.deviceId,
      warnings,
    });
  } catch (error) {
    aborted = error instanceof CommandAborted;
    throw error;
  } finally {
    await reapTargetRooted(target, opts.hooks, warnings);
    await syncTarget(target, teardownSignal, warnings);
    await removeWorkdir(paths.wd.root, warnings);
    try {
      await subOp('deploy.unmountChroot', { target_path: target }, ctx, teardownSignal);
    } catch {
      warnings.push('chroot_unmount_failed');
    }
    for (const point of mounted) {
      if (await isMountpoint(point, teardownSignal)) warnings.push(`chroot_unmount_incomplete:${point}`);
    }
    await finishMarker(paths.marker, aborted ? 'aborted' : 'finished', warnings);
  }
}
