import { z } from 'zod';

export const checkCcMode = {
  input: z.object({}),
  output: z.object({
    cc_enabled: z
      .boolean()
      .describe(
        'True iff any detected NVIDIA GPU reports Confidential Compute enabled. Benchmarks must be skipped when true.',
      ),
    skip_benchmarks: z
      .boolean()
      .optional()
      .describe("Convenience flag mirroring `cc_enabled`; set so callers don't need to re-derive the decision."),
    cc_check_error: z
      .string()
      .optional()
      .describe(
        'Error message when the CC probe itself failed to run. Non-fatal — the saga treats cc_enabled as false and proceeds.',
      ),
  }),
} as const;

export const checkGpus = {
  input: z.object({}),
  output: z.object({
    gpu_count: z.number().int().nonnegative().describe('Number of GPUs reported by nvidia-smi.'),
    gpus: z.array(z.string()).describe('GPU product names, one per device, in nvidia-smi index order.'),
    skip_benchmarks: z.boolean().describe('True when gpu_count is 0 or the probe failed.'),
    gpu_check_error: z.string().optional().describe('Error message when nvidia-smi could not be run.'),
  }),
} as const;

export const BenchmarkType = z
  .enum(['all', 'gpu_burn', 'nccl'])
  .describe("Which benchmarks to run: 'all' (gpu-burn + NCCL), 'gpu_burn' (skip NCCL), or 'nccl' (skip gpu-burn).");
export type BenchmarkType = z.infer<typeof BenchmarkType>;

export const runBenchmarks = {
  input: z.object({
    benchmark_type: BenchmarkType.default('all').describe('Which benchmark(s) to run. See BenchmarkType.'),
    duration: z
      .string()
      .default('30m')
      .describe("Duration string passed to gpu-burn, e.g. '30m', '1h'. NCCL duration is fixed per-iteration."),
  }),
  output: z.object({
    benchmark_type: z.string().describe('Echoes the input benchmark_type for downstream result classification.'),
    gpu_benchmarks: z
      .record(z.string(), z.unknown())
      .describe(
        'Merged per-benchmark result dict, e.g. { gpu_burn: {...}, nccl: {...} }. Opaque shape — hub consumes as JSON.',
      ),
    gpu_burn_passed: z.boolean().describe('Overall gpu-burn pass/fail verdict; false when skipped.'),
    nccl_passed: z.boolean().describe('Overall NCCL pass/fail verdict; false when skipped.'),
  }),
} as const;

export const SUITE_NAME_REGEX = /^[a-z0-9_-]+$/i;

export const runInferenceBenchmarks = {
  input: z.object({
    suites: z
      .array(z.string().regex(SUITE_NAME_REGEX))
      .min(1)
      .describe('run.py suites to run, in order, e.g. per_gpu, llm, image, stt, tts.'),
    image_prefix: z
      .string()
      .describe(
        'Registry path with trailing slash that the runner and the suite images are pulled from, e.g. the bridge cache.',
      ),
    runner_tag: z.string().default('latest').describe('Tag of the benchmark-runner image under image_prefix.'),
  }),
  output: z.object({
    summaries: z
      .record(z.string(), z.record(z.string(), z.unknown()))
      .describe(
        'summary.json per completed suite, keyed by suite name, as written by run.py. Opaque to the agent; the hub stores it.',
      ),
    failed_suites: z.array(z.string()).describe('Suites whose run.py exited non-zero or produced no summary.json.'),
  }),
} as const;

export const operations = {
  checkCcMode,
  checkGpus,
  runBenchmarks,
  runInferenceBenchmarks,
} as const;
