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

export const GPUVAL_PROFILES = ['quick', 'standard', 'full'] as const;
export const GPUVAL_TIERS = ['health', 'primitives', 'burnin', 'inference'] as const;
// A tier name or a test id such as primitives.gemm.
export const GPUVAL_SELECTION_REGEX = /^[a-z]+(\.[a-z0-9_]+)?$/;
// Step name emitted by the bridge gpu-validation saga when it enqueues its result.
export const GPU_VALIDATION_RESULT_STEP = 'gpu_validation_result';

export const GpuvalProfile = z
  .enum(GPUVAL_PROFILES)
  .describe('gpuval profile: quick runs health and primitives, standard adds burn-in, full adds inference.');
export type GpuvalProfile = z.infer<typeof GpuvalProfile>;

const metricMap = z.record(z.string(), z.number()).describe('Metric values keyed by metric name.');
const gpuvalOutcome = z.enum(['pass', 'warn', 'fail']).describe('Outcome of one check or judgment.');

export const GpuvalTestStatus = z
  .enum(['pass', 'warn', 'fail', 'n_a', 'skipped', 'error'])
  .describe('Final status of one test.');
export type GpuvalTestStatus = z.infer<typeof GpuvalTestStatus>;
export const GpuvalVerdictStatus = z.enum(['pass', 'warn', 'fail', 'incomplete']).describe('Verdict of the whole run.');
export type GpuvalVerdictStatus = z.infer<typeof GpuvalVerdictStatus>;

const gpuvalGpu = z.object({
  index: z.number().int().describe('nvidia-smi index of the GPU.'),
  uuid: z.string().describe('GPU UUID.'),
  serial: z.string().describe('Board serial number.'),
  model: z.string().describe('Product name.'),
  memory_mib: z.number().int().describe('Total memory in MiB.'),
  pci_bus_id: z.string().describe('PCI bus id.'),
  vbios: z.string().describe('VBIOS version.'),
});

const gpuvalHost = z.object({
  hostname: z.string().describe('Host name.'),
  driver: z.string().describe('NVIDIA driver version.'),
  cuda: z.string().describe('CUDA version the driver supports.'),
  gpus: z.array(gpuvalGpu).describe('GPUs of the host.'),
  nvlink: z.record(z.string(), z.unknown()).nullable().describe('NVLink topology, or null when there is none.'),
  infiniband: z.array(z.record(z.string(), z.unknown())).describe('InfiniBand ports of the host.'),
});

const gpuvalCheck = z.object({
  name: z.string().describe('Check name.'),
  outcome: gpuvalOutcome,
  reason: z.string().describe('Why the check has this outcome.'),
});

const gpuvalJudgment = z.object({
  metric: z.string().describe('Metric that was judged.'),
  gpu: z.number().int().nullable().describe('GPU index, or null for a host-wide metric.'),
  value: z.number().describe('Measured value.'),
  limit: z.enum(['reference', 'chassis']).describe('Whether a reference file or the chassis comparison set the limit.'),
  threshold: z.number().describe('Limit the value was compared with.'),
  outcome: gpuvalOutcome,
  reason: z.string().describe('Why the value has this outcome.'),
});

const gpuvalTest = z.object({
  id: z.string().describe('Test id, e.g. primitives.gemm.'),
  tier: z.enum(GPUVAL_TIERS).describe('Tier of the test.'),
  status: GpuvalTestStatus,
  reason: z.string().describe('Why the test has this status.'),
  started_at: z.string().nullable().describe('ISO start time, or null when the test did not start.'),
  duration_s: z.number().nullable().describe('Run time in seconds, or null when the test did not start.'),
  image: z.string().nullable().describe('Image the test ran in.'),
  params: z.record(z.string(), z.unknown()).describe('Parameters the test ran with.'),
  metrics: z
    .object({
      per_gpu: z.record(z.string().regex(/^[0-9]+$/), metricMap).describe('Metrics keyed by GPU index.'),
      total: metricMap,
    })
    .describe('Measured metrics.'),
  not_applicable: z.record(z.string(), z.string()).describe('Parts of the test that did not apply, with the reason.'),
  checks: z.array(gpuvalCheck).describe('Pass/fail checks of the test.'),
  judgments: z.array(gpuvalJudgment).describe('Metric values judged against limits.'),
  artifacts: z.array(z.string()).describe('Files the test left in its output directory.'),
  key_metric: z.string().nullable().describe('Metric that summarizes the test, or null.'),
});

// Not strict: a field a later gpuval release adds must not discard a multi-hour run.
export const gpuvalReport = z
  .object({
    schema: z.literal('gpuval.report/v1').describe('Report schema id.'),
    run: z
      .object({
        id: z.string().describe('Run id chosen by gpuval.'),
        suite_version: z.string().describe('gpuval version that wrote the report.'),
        profile: z.string().describe('Profile the run used.'),
        config: z.record(z.string(), z.unknown()).describe('Effective gpuval config.'),
        images: z.record(z.string(), z.string()).describe('Image references the run pulled, keyed by image name.'),
        limits_source: z.string().nullable().describe('Reference file the limits came from, or null.'),
        started_at: z.string().describe('ISO start time.'),
        finished_at: z.string().nullable().describe('ISO end time, or null when the run was stopped early.'),
        stopped: z.boolean().describe('True when a signal stopped the run.'),
      })
      .describe('Run metadata.'),
    hosts: z.array(gpuvalHost).describe('Inventory of the host the run tested.'),
    tests: z.array(gpuvalTest).describe('Tests in run order.'),
    verdict: z
      .object({
        status: GpuvalVerdictStatus,
        counts: z
          .object({
            pass: z.number().int(),
            warn: z.number().int(),
            fail: z.number().int(),
            n_a: z.number().int(),
            skipped: z.number().int(),
            error: z.number().int(),
          })
          .describe('Number of tests per status.'),
        missing_references: z.array(z.string()).describe('Metrics that had no reference limit.'),
      })
      .describe('Verdict of the run.'),
  })
  .describe('gpuval report, schema gpuval.report/v1.');

export type GpuvalReport = z.infer<typeof gpuvalReport>;

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export const runGpuval = {
  input: z.object({
    runner_image: z
      .string()
      .min(1)
      .describe('Full reference of the gpuval-runner image, e.g. brokkr.lan:5000/<project>/gpuval-runner:v1.0.0.'),
    image_prefix: z
      .string()
      .min(1)
      .describe('Registry prefix with trailing slash that gpuval pulls its test images from, e.g. the bridge cache.'),
    profile: GpuvalProfile,
    tests: z
      .array(z.string().regex(GPUVAL_SELECTION_REGEX))
      .min(1)
      .optional()
      .describe('Tiers or test ids to run instead of the whole profile (gpuval --only).'),
    expect_gpus: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('GPU count the host must have; health.preflight fails on a mismatch.'),
    run_id: z
      .string()
      .regex(/^[A-Za-z0-9-]+$/)
      .describe('Names the output directory of the run on the scratch disk.'),
    timeout_s: z.number().int().positive().describe('Seconds the run may take before the agent stops it.'),
    hf_endpoint: z
      .string()
      .url()
      .refine(isHttpUrl, { message: 'hf_endpoint must be an http:// or https:// URL' })
      .optional()
      .describe('Hugging Face endpoint the inference tests download models through, e.g. the bridge cache.'),
    hf_token: z
      .string()
      .min(1)
      .optional()
      .describe('Hugging Face read token for gated models. Reaches the containers through the environment only.'),
  }),
  output: z.object({
    exit_code: z.number().int().describe('gpuval exit code: 0 for pass or warn, 1 for fail, 2 for incomplete.'),
    report: gpuvalReport,
  }),
} as const;

export const operations = {
  checkCcMode,
  checkGpus,
  runGpuval,
} as const;
