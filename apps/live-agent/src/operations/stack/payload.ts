import { STACK_MAX_LOG_TAIL_CHARS, type OperationInput, type StepResult } from '@repo/bridge-agent-protocol';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { HandlerContext } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { CommandAborted, CommandOutputTooLarge, CommandTimeout, run } from '../../exec';
import { makeLogger } from '../../logger';
import { captureOutputs } from './outputs';
import { buildEnv, stageWorkdir, type Workdir } from './workdir';
const logger = makeLogger('stack');

export type RunStepInput = OperationInput<'stack.runStep'>;
type MarkerState = 'started' | 'finished' | 'aborted';

const MAX_STREAM_CHARS = 4 * 1024 * 1024;

export function setupFailed(reason: NonNullable<StepResult['reason']>, warnings: string[]): StepResult {
  return { outcome: 'setup_failed', exit_code: -1, outputs: {}, reason, warnings };
}

export async function writeMarker(path: string, state: MarkerState): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, state, { mode: 0o600 });
}

export async function finishMarker(path: string, state: MarkerState, warnings: string[]): Promise<void> {
  try {
    await writeMarker(path, state);
  } catch {
    warnings.push('marker_write_failed');
  }
}

export async function removeWorkdir(root: string, warnings: string[]): Promise<void> {
  try {
    await rm(root, { recursive: true, force: true });
  } catch {
    warnings.push('workdir_cleanup_failed');
  }
}

class LineTail {
  private lines: string[] = [];
  private chars = 0;

  readonly push = (line: string): void => {
    this.lines.push(line);
    this.chars += line.length + 1;
    while (this.chars > STACK_MAX_LOG_TAIL_CHARS && this.lines.length > 1) {
      this.chars -= (this.lines.shift() ?? '').length + 1;
    }
  };

  text(): string {
    return this.lines.join('\n').slice(-STACK_MAX_LOG_TAIL_CHARS);
  }
}

function isSpawnError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'EACCES');
}

export async function stagePayload(wd: Workdir, input: RunStepInput, warnings: string[]): Promise<boolean> {
  try {
    await rm(wd.root, { recursive: true, force: true });
    await stageWorkdir(wd, input.step);
    return true;
  } catch (error) {
    logger.warn('stack workdir staging failed', { dispatch_id: input.step.dispatch_id, err: getErrorMessage(error) });
    warnings.push('workdir_failed');
    return false;
  }
}

export async function runPayload(
  cmd: string,
  args: readonly string[],
  input: RunStepInput,
  wd: Workdir,
  ctx: HandlerContext,
  opts: { deviceId: string; cwd?: string; warnings: string[] },
): Promise<StepResult> {
  const { warnings } = opts;
  const tail = input.step.inputs.some((i) => i.secret) ? null : new LineTail();
  const result = (exit_code: number, reason?: StepResult['reason']): StepResult => ({
    outcome: 'exited',
    exit_code,
    outputs: {},
    warnings,
    ...(reason !== undefined ? { reason } : {}),
    ...(tail !== null ? { log_tail: tail.text() } : {}),
  });

  let exited: StepResult;
  try {
    const r = await run(cmd, args, {
      env: buildEnv(input.step, wd, { deviceId: opts.deviceId, mode: input.mode }),
      cwd: opts.cwd,
      timeout_ms: input.timeout_s * 1000,
      signal: ctx.signal,
      quiet: true,
      quiet_nonzero: true,
      suppress_failure_stderr: true,
      max_stdout_chars: MAX_STREAM_CHARS,
      max_stderr_chars: MAX_STREAM_CHARS,
      onStdoutLine: tail?.push,
      onStderrLine: tail?.push,
    });
    exited = result(r.exit_code);
  } catch (error) {
    if (error instanceof CommandAborted) throw error;
    if (error instanceof CommandTimeout) exited = result(124, 'timeout');
    else if (error instanceof CommandOutputTooLarge) exited = result(-1, 'output_overflow');
    else if (isSpawnError(error)) return setupFailed('spawn_failed', warnings);
    else throw new Error(`stack step failed to run: ${getErrorMessage(error)}`);
  }

  try {
    exited.outputs = await captureOutputs(wd.outputsDir, input.step.outputs, warnings);
  } catch {
    warnings.push('outputs_unreadable');
  }
  return exited;
}

export interface StepPaths {
  wd: Workdir;
  marker: string;
}
