import { SUITE_NAME_REGEX } from '@repo/bridge-agent-protocol';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { registerOperation } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { run } from '../../exec';
import { makeLogger } from '../../logger';

const logger = makeLogger('benchmark.inference');

const RUNNER_IMAGE_NAME = 'benchmark-runner';
export const HOST_CHECKOUT = '/opt/brokkr/inference-benchmarks';
const IMAGE_CHECKOUT = '/opt/inference-benchmarks';
const RESULTS_DIR = `${HOST_CHECKOUT}/vllm_bench/results`;
const PULL_TIMEOUT_MS = 30 * 60_000;
const SUITE_TIMEOUT_MS = 6 * 3_600_000;
const SHORT_TIMEOUT_MS = 60_000;

export interface InferenceBenchmarksResult {
  summaries: Record<string, Record<string, unknown>>;
  failed_suites: string[];
}

export interface RunInferenceBenchmarksInput {
  suites: string[];
  image_prefix: string;
  runner_tag: string;
}

export async function runInferenceBenchmarks(
  input: RunInferenceBenchmarksInput,
  reportProgress: (fraction: number, message: string) => void = () => undefined,
): Promise<InferenceBenchmarksResult> {
  const runnerImage = `${input.image_prefix}${RUNNER_IMAGE_NAME}:${input.runner_tag}`;
  reportProgress(0, `pulling ${runnerImage}`);
  await runOrThrow('docker', ['pull', runnerImage], PULL_TIMEOUT_MS);
  await copyCheckoutToHost(runnerImage);

  const summaries: Record<string, Record<string, unknown>> = {};
  const failed: string[] = [];
  for (const [index, suite] of input.suites.entries()) {
    reportProgress(index / input.suites.length, `suite ${suite} starting`);
    const outcome = SUITE_NAME_REGEX.test(suite) ? await runSuite(runnerImage, input.image_prefix, suite) : null;
    if (!SUITE_NAME_REGEX.test(suite)) {
      logger.warn(
        `refusing suite name ${JSON.stringify(suite)}: only letters, digits, dashes and underscores are allowed`,
      );
    }
    if (outcome === null) {
      failed.push(suite);
    } else {
      summaries[suite] = outcome;
    }
    reportProgress((index + 1) / input.suites.length, `suite ${suite} ${outcome === null ? 'failed' : 'done'}`);
  }
  return { summaries, failed_suites: failed };
}

async function copyCheckoutToHost(runnerImage: string): Promise<void> {
  const created = await runOrThrow('docker', ['create', runnerImage], SHORT_TIMEOUT_MS);
  const container = created.stdout.trim();
  try {
    await runOrThrow('rm', ['-rf', HOST_CHECKOUT], SHORT_TIMEOUT_MS);
    await runOrThrow('docker', ['cp', `${container}:${IMAGE_CHECKOUT}`, HOST_CHECKOUT], SHORT_TIMEOUT_MS);
  } finally {
    await run('docker', ['rm', '-f', container], { timeout_ms: SHORT_TIMEOUT_MS, quiet_nonzero: true });
  }
}

async function runSuite(
  runnerImage: string,
  imagePrefix: string,
  suite: string,
): Promise<Record<string, unknown> | null> {
  const args = [
    'run',
    '--rm',
    '--gpus',
    'all',
    '-v',
    '/var/run/docker.sock:/var/run/docker.sock',
    '-v',
    `${HOST_CHECKOUT}:${HOST_CHECKOUT}`,
    '-v',
    '/models:/models',
    '-e',
    `IMAGE_PREFIX=${imagePrefix}`,
    '-e',
    `RESULTS_DIR=${RESULTS_DIR}`,
    '-w',
    `${HOST_CHECKOUT}/vllm_bench`,
    runnerImage,
    suite,
  ];
  const startedAt = Date.now();
  try {
    const result = await run('docker', args, {
      timeout_ms: SUITE_TIMEOUT_MS,
      onStdoutLine: (line) => logger.info(`${suite}: ${line}`),
      quiet_nonzero: true,
    });
    if (result.exit_code !== 0) {
      logger.warn(`suite ${suite} exited ${result.exit_code}`);
    }
  } catch (error) {
    logger.warn(`suite ${suite} could not run: ${getErrorMessage(error)}`);
  }
  return readNewestSummary(suite, startedAt);
}

async function readNewestSummary(suite: string, notBefore: number): Promise<Record<string, unknown> | null> {
  const suiteDir = join(RESULTS_DIR, suite);
  let runs: string[];
  try {
    runs = (await readdir(suiteDir)).sort().reverse();
  } catch {
    return null;
  }
  for (const runName of runs) {
    const path = join(suiteDir, runName, 'summary.json');
    try {
      const info = await stat(path);
      if (info.mtimeMs < notBefore) return null;
      const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
    } catch {
      continue;
    }
  }
  return null;
}

async function runOrThrow(cmd: string, args: string[], timeoutMs: number) {
  const result = await run(cmd, args, { timeout_ms: timeoutMs });
  if (result.exit_code !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed (exit=${result.exit_code}): ${result.stderr.trim()}`);
  }
  return result;
}

export function registerRunInferenceBenchmarks(): void {
  registerOperation('benchmark.runInferenceBenchmarks', async (input, ctx) =>
    runInferenceBenchmarks(input, (fraction, message) => ctx.reportProgress(fraction, message)),
  );
}
