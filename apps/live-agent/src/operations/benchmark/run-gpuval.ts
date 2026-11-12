import { gpuvalReport, type GpuvalReport, type OperationInput } from '@repo/bridge-agent-protocol';
import { isRecord } from '@repo/utils';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { registerOperation } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { run } from '../../exec';
import { makeLogger } from '../../logger';
import { SCRATCH_MOUNT } from '../storage/prepare-scratch';

const logger = makeLogger('benchmark.gpuval');

// The tests start in sibling containers, so the output directory must have the same path on the host and in the runner.
export const GPUVAL_ROOT = `${SCRATCH_MOUNT}/gpuval`;
const MODEL_CACHE = '/models';
const PULL_TIMEOUT_MS = 30 * 60_000;
const STOP_TIMEOUT_MS = 150_000;
// exec reports -1 when the docker client dies on a signal it did not send, so the runner may still be running.
const UNKNOWN_EXIT = -1;

export type RunGpuvalInput = OperationInput<'benchmark.runGpuval'>;

export interface RunGpuvalResult {
  exit_code: number;
  report: GpuvalReport;
}

type ReportProgress = (fraction: number, message: string) => void;

function hfEnvironment(input: RunGpuvalInput): Record<string, string> {
  const env: Record<string, string> = {};
  if (input.hf_endpoint) env.HF_ENDPOINT = input.hf_endpoint;
  if (input.hf_token) env.HF_TOKEN = input.hf_token;
  return env;
}

export function gpuvalArgs(input: RunGpuvalInput, runner: string, output: string, envNames: string[]): string[] {
  return [
    'run',
    '--rm',
    '--name',
    runner,
    '--network',
    'host',
    '-v',
    '/var/run/docker.sock:/var/run/docker.sock',
    '-v',
    `${GPUVAL_ROOT}:${GPUVAL_ROOT}`,
    // Names only: docker reads the values from its own environment, so the token never reaches argv.
    ...envNames.flatMap((name) => ['-e', name]),
    input.runner_image,
    'run',
    '--profile',
    input.profile,
    ...(input.tests ? ['--only', input.tests.join(',')] : []),
    ...(input.expect_gpus ? ['--expect-gpus', String(input.expect_gpus)] : []),
    '--output',
    output,
    '--model-cache',
    MODEL_CACHE,
    '--image-prefix',
    input.image_prefix,
  ];
}

export function progressMessage(line: string): string | null {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(event) || typeof event.event !== 'string') return null;
  switch (event.event) {
    case 'run_started':
      return `gpuval run started (profile ${String(event.profile)})`;
    case 'test_started':
      return `${String(event.test)} started`;
    case 'test_finished':
      return `${String(event.test)} finished: ${String(event.status)}`;
    case 'run_finished':
      return `gpuval run finished: ${String(event.verdict)}`;
    default:
      return null;
  }
}

export async function runGpuval(
  input: RunGpuvalInput,
  reportProgress: ReportProgress = () => undefined,
): Promise<RunGpuvalResult> {
  const hfEnv = hfEnvironment(input);
  const token = hfEnv.HF_TOKEN;
  // The report and its errors reach tenants, so they name images by digest only, never by the zone registry path.
  const redact = (text: string): string => {
    const withoutPrefix = text.replaceAll(input.image_prefix, '');
    return token ? withoutPrefix.replaceAll(token, '[REDACTED]') : withoutPrefix;
  };
  reportProgress(0, `pulling ${redact(input.runner_image)}`);
  try {
    await runOrThrow('docker', ['pull', input.runner_image], PULL_TIMEOUT_MS);
  } catch (error) {
    throw new Error(redact(getErrorMessage(error)));
  }
  const output = join(GPUVAL_ROOT, input.run_id);
  await mkdir(GPUVAL_ROOT, { recursive: true });

  const runner = `brokkr-gpuval-${randomBytes(4).toString('hex')}`;
  let exitCode = UNKNOWN_EXIT;
  try {
    const result = await run('docker', gpuvalArgs(input, runner, output, Object.keys(hfEnv)), {
      timeout_ms: input.timeout_s * 1000,
      env: { ...process.env, ...hfEnv },
      onStdoutLine: (line) => {
        const message = progressMessage(line);
        if (message !== null) reportProgress(0, redact(message));
      },
      quiet_nonzero: true,
      redact,
    });
    exitCode = result.exit_code;
    if (exitCode !== 0) logger.warn(redact(`gpuval exited ${exitCode}: ${result.stderr.trim().slice(-500)}`));
  } catch (error) {
    logger.warn(redact(`gpuval could not finish: ${getErrorMessage(error)}`));
  }
  // A stopped gpuval still writes its report, so read it after the stop.
  if (exitCode === UNKNOWN_EXIT) await stopRunner(runner, redact);
  const report = await readReport(output, exitCode, redact);
  reportProgress(1, `gpuval verdict ${report.verdict.status}`);
  return { exit_code: exitCode, report };
}

async function stopRunner(runner: string, redact: (text: string) => string): Promise<void> {
  let failure: string | null = null;
  try {
    const result = await run('docker', ['stop', '-t', '120', runner], {
      timeout_ms: STOP_TIMEOUT_MS,
      // Own signal: exec refuses any command inside an aborted dispatch, and this stop must still run.
      signal: new AbortController().signal,
      quiet_nonzero: true,
      redact,
    });
    if (result.exit_code !== 0 && !/no such container/i.test(result.stderr)) {
      failure = result.stderr.trim() || `exit ${result.exit_code}`;
    }
  } catch (error) {
    failure = getErrorMessage(error);
  }
  if (failure !== null) logger.warn(redact(`gpuval runner ${runner} could not be stopped: ${failure}`));
}

function redactStrings(value: unknown, redact: (text: string) => string): unknown {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map((item) => redactStrings(item, redact));
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactStrings(item, redact)]));
  }
  return value;
}

async function readReport(output: string, exitCode: number, redact: (text: string) => string): Promise<GpuvalReport> {
  let raw: string;
  try {
    raw = await readFile(join(output, 'report.json'), 'utf8');
  } catch {
    throw new Error(`gpuval wrote no report.json (exit ${exitCode})`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`gpuval report.json is not valid JSON (exit ${exitCode})`);
  }
  const parsed = gpuvalReport.safeParse(redactStrings(json, redact));
  if (!parsed.success) {
    throw new Error(`gpuval report.json does not match gpuval.report/v1: ${parsed.error.issues[0]?.message ?? ''}`);
  }
  return parsed.data;
}

async function runOrThrow(cmd: string, args: string[], timeoutMs: number) {
  const result = await run(cmd, args, { timeout_ms: timeoutMs });
  if (result.exit_code !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed (exit=${result.exit_code}): ${result.stderr.trim()}`);
  }
  return result;
}

export function registerRunGpuval(): void {
  registerOperation('benchmark.runGpuval', async (input, ctx) =>
    runGpuval(input, (fraction, message) => ctx.reportProgress(fraction, message)),
  );
}
