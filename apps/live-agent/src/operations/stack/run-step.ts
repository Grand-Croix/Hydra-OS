import type { StepResult } from '@repo/bridge-agent-protocol';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CodedOperationError } from '../../dispatch/operation-error';
import { registerOperation, type HandlerContext } from '../../dispatch/registry';
import { CommandAborted } from '../../exec';
import { makeLogger } from '../../logger';
import { executeChroot, type ChrootHooks } from './chroot';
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
import { workdirLayout } from './workdir';
const logger = makeLogger('stack');

const COMPLETED_CACHE_SIZE = 256;

const DEFAULTS: ChrootHooks & { runRoot: string } = {
  runRoot: '/run',
  procRoot: '/proc',
  reapDeadlineMs: 5_000,
  kill: (pid, signal) => process.kill(pid, signal),
};
let cfg = { ...DEFAULTS };

const inflight = new Map<string, { promise: Promise<StepResult>; signal: AbortSignal }>();
const completed = new Map<string, StepResult>();

export function _configureStackForTesting(overrides: Partial<typeof DEFAULTS>): void {
  cfg = { ...cfg, ...overrides };
}

export function _resetStackForTesting(): void {
  cfg = { ...DEFAULTS };
  inflight.clear();
  completed.clear();
}

async function readMarker(path: string): Promise<string | null> {
  try {
    return (await readFile(path, 'utf-8')).trim();
  } catch {
    return null;
  }
}

async function executeLive(
  input: RunStepInput,
  ctx: HandlerContext,
  paths: StepPaths,
  deviceId: string,
): Promise<StepResult> {
  const warnings: string[] = [];
  await writeMarker(paths.marker, 'started');
  let aborted = false;
  // Cleanup warnings land in the returned result, which shares this array.
  try {
    if (!(await stagePayload(paths.wd, input, warnings))) return setupFailed('workdir_failed', warnings);
    return await runPayload('/bin/bash', [paths.wd.entrypoint], input, paths.wd, ctx, {
      deviceId,
      cwd: paths.wd.root,
      warnings,
    });
  } catch (error) {
    aborted = error instanceof CommandAborted;
    throw error;
  } finally {
    await removeWorkdir(paths.wd.root, warnings);
    await finishMarker(paths.marker, aborted ? 'aborted' : 'finished', warnings);
  }
}

function remember(workId: string, result: StepResult): void {
  completed.set(workId, result);
  if (completed.size > COMPLETED_CACHE_SIZE) {
    const oldest = completed.keys().next().value;
    if (oldest !== undefined) completed.delete(oldest);
  }
}

function dedupe(
  workId: string,
  marker: string,
  signal: AbortSignal,
  execute: () => Promise<StepResult>,
): Promise<StepResult> {
  const done = completed.get(workId);
  if (done) return Promise.resolve(done);
  const running = inflight.get(workId);
  if (running && !running.signal.aborted) return running.promise;
  // A re-dispatch after a session loss must not inherit the aborting run's outcome; it re-runs once that settles.
  if (running) {
    return running.promise.then(
      () => dedupe(workId, marker, signal, execute),
      () => dedupe(workId, marker, signal, execute),
    );
  }

  const promise = (async () => {
    const prior = await readMarker(marker);
    // A started/finished marker with no memory record means the agent restarted mid-step.
    if (prior === 'started' || prior === 'finished') return setupFailed('interrupted', []);
    const result = await execute();
    remember(workId, result);
    return result;
  })().finally(() => inflight.delete(workId));
  inflight.set(workId, { promise, signal });
  return promise;
}

export function registerStackOperations(options: { deviceId: string; stacksEnabled: boolean }): void {
  registerOperation('stack.runStep', async (input, ctx) => {
    if (!options.stacksEnabled) {
      throw new CodedOperationError('STACKS_DISABLED', 'stack steps are disabled on this agent');
    }
    const sha = createHash('sha256').update(ctx.work_id).digest('hex');
    const paths: StepPaths = {
      wd: workdirLayout(join(cfg.runRoot, 'brokkr-stack', sha)),
      marker: join(cfg.runRoot, 'brokkr-stack-markers', sha),
    };
    const started = Date.now();
    const result = await dedupe(ctx.work_id, paths.marker, ctx.signal, async () => {
      if (input.mode === 'live') return executeLive(input, ctx, paths, options.deviceId);
      if (input.target_path === undefined) return setupFailed('payload_invalid', []);
      return executeChroot(input, input.target_path, ctx, paths, { deviceId: options.deviceId, hooks: cfg });
    });
    logger.info('stack step finished', {
      dispatch_id: input.step.dispatch_id,
      mode: input.mode,
      outcome: result.outcome,
      exit_code: result.exit_code,
      reason: result.reason,
      duration_ms: Date.now() - started,
    });
    return result;
  });
}
