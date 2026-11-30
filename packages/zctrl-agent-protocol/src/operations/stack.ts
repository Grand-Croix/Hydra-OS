import { z } from 'zod';

import { TargetPath } from './storage.js';

export const STACK_MAX_FILES = 256;
export const STACK_MAX_FILES_DECODED_BYTES = 1024 * 1024;
export const STACK_MAX_INPUTS = 128;
const STACK_MAX_OUTPUTS = 64;
const STACK_MAX_INPUT_VALUE_CHARS = 1024 * 1024;
export const STACK_MAX_OUTPUT_CHARS = 64 * 1024;
export const STACK_MAX_OUTPUTS_TOTAL_CHARS = 1024 * 1024;
export const STACK_MAX_LOG_TAIL_CHARS = 8 * 1024;

const MAX_BASE64_CHARS = Math.ceil(STACK_MAX_FILES_DECODED_BYTES / 3) * 4;

function base64DecodedLength(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

const RelativePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => !p.startsWith('/'), { message: 'must be a relative path' })
  .refine((p) => !p.includes('\0'), { message: 'must not contain NUL' })
  .refine((p) => p.split('/').every((s) => s !== '' && s !== '.' && s !== '..'), {
    message: "must not contain empty, '.' or '..' path segments",
  })
  .describe('Path relative to the step workdir; no absolute paths, NUL bytes or traversal segments.');

// Secret-bearing strings stay length-checked only: INVALID_INPUT returns error.format() to the
// zone controller.
const SecretSafeString = (max: number) => z.string().max(max);

const TopologyEntry = z.object({
  rental_id: z.string().max(256).describe('Rental that owns the host this entry describes.'),
  name: z.string().max(256).describe('Host name within the stack topology.'),
  value: z.string().max(4096).describe('Resolved value for that host.'),
});

export const ResolvedInput = z
  .object({
    name: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/, { message: 'invalid input name' })
      .describe('Input name; rendered as BROKKR_INPUT_<NAME>, inputs/<name> and a tfvars key.'),
    value: z
      .union([SecretSafeString(STACK_MAX_INPUT_VALUE_CHARS), z.array(TopologyEntry).max(1024)])
      .describe('Resolved scalar value, or a per-role topology array.'),
    secret: z.boolean().describe('True when the value is secret material; suppresses log_tail for the whole step.'),
  })
  .refine((i) => !i.secret || typeof i.value === 'string', {
    message: 'secret inputs must have a string value',
    path: ['value'],
  });

export const OutputSpec = z.object({
  name: z.string().min(1).max(128).describe('Output name the captured content is reported under.'),
  path: RelativePath.describe('File under the step outputs directory to capture.'),
});

export const PayloadFile = z.object({
  path: RelativePath.describe('Path of the file under payload/.'),
  content_base64: SecretSafeString(MAX_BASE64_CHARS).describe('Base64-encoded file content.'),
  executable: z.boolean().default(false).describe('Write the file with mode 0755 instead of 0644.'),
});

export const StepDispatch = z
  .object({
    dispatch_id: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,128}$/, { message: 'invalid dispatch_id' })
      .describe('Hub-assigned id correlating this step dispatch with its StepResult.'),
    stack: z.string().min(1).max(256).describe('Stack name.'),
    role: z.string().min(1).max(256).describe('Role within the stack.'),
    step: z.string().min(1).max(256).describe('Step name within the role.'),
    host_id: z.string().min(1).max(256).describe('Host this slice targets.'),
    executor: z.enum(['bash']).describe('Payload executor. Only bash exists today.'),
    scope: z.enum(['PER_HOST']).describe('Dispatch scope. Only PER_HOST exists today.'),
    command: SecretSafeString(STACK_MAX_INPUT_VALUE_CHARS).optional().describe('Inline bash script body.'),
    path: z.string().max(4096).optional().describe('Informational label of the payloads/<path> the files came from.'),
    stack_image: z.string().max(4096).optional().describe('Informational stack image reference.'),
    files: z
      .array(PayloadFile)
      .min(1)
      .max(STACK_MAX_FILES)
      .optional()
      .describe('Hub-resolved payload files; entrypoint.sh is the script that runs.'),
    inputs: z.array(ResolvedInput).max(STACK_MAX_INPUTS).describe('Resolved inputs for this step.'),
    outputs: z.array(OutputSpec).max(STACK_MAX_OUTPUTS).describe('Outputs the agent captures after the run.'),
    teardown: z.boolean().default(false).describe('True for teardown steps.'),
    context: z
      .record(z.string().regex(/^BROKKR_[A-Z0-9_]{1,64}$/, { message: 'invalid context key' }), z.string().max(4096))
      .refine((c) => Object.keys(c).every((k) => !k.startsWith('BROKKR_INPUT_')), {
        message: 'context keys must not use the BROKKR_INPUT_ prefix reserved for inputs',
      })
      .describe('Implicit BROKKR_* context exported to the payload; agent-set keys take precedence.'),
  })
  .superRefine((s, ctx) => {
    if ((s.command === undefined) === (s.files === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'exactly one of command or files is required' });
    }
    if (s.path !== undefined && s.files === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'path requires files', path: ['path'] });
    }
    const envKeys = s.inputs.map((i) => i.name.toUpperCase().replace(/[^A-Z0-9]/g, '_'));
    if (new Set(envKeys).size !== envKeys.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'input names must be unique after env-key normalisation',
        path: ['inputs'],
      });
    }
    if (new Set(s.outputs.map((o) => o.name)).size !== s.outputs.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'output names must be unique', path: ['outputs'] });
    }
    if (s.files !== undefined) {
      const decoded = s.files.reduce((n, f) => n + base64DecodedLength(f.content_base64), 0);
      if (decoded > STACK_MAX_FILES_DECODED_BYTES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'files exceed the decoded size cap', path: ['files'] });
      }
      if (!s.files.some((f) => f.path === 'entrypoint.sh')) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'files must include entrypoint.sh', path: ['files'] });
      }
    }
  });

const StepOutcome = z
  .enum(['exited', 'setup_failed'])
  .describe('exited: the payload ran and returned exit_code; setup_failed: the payload process never started.');

export const StepFailureReason = z
  .enum([
    'timeout',
    'output_overflow',
    'spawn_failed',
    'payload_invalid',
    'chroot_unavailable',
    'interrupted',
    'workdir_failed',
    'agent_disabled',
    'unknown_operation',
    'agent_version_mismatch',
    'secret_unavailable',
    'agent_error',
  ])
  .describe('Why the step did not complete normally. The last five are emitted only by the zone controller.');

export const StepResult = z.object({
  outcome: StepOutcome,
  exit_code: z
    .number()
    .int()
    .describe('Raw payload exit code (0 converged, 75 in progress, 255 degraded); the engine classifies it.'),
  outputs: z
    .record(z.string().max(STACK_MAX_OUTPUT_CHARS))
    .refine((o) => Object.values(o).reduce((n, v) => n + v.length, 0) <= STACK_MAX_OUTPUTS_TOTAL_CHARS, {
      message: 'outputs exceed the total size cap',
    })
    .describe('Captured declared outputs by name.'),
  reason: StepFailureReason.optional(),
  log_tail: z
    .string()
    .max(STACK_MAX_LOG_TAIL_CHARS)
    .optional()
    .describe('Tail of the payload output. Omitted whenever any input is secret.'),
  warnings: z
    .array(z.string())
    .default([])
    .describe('Non-fatal problems (missing outputs, cleanup or unmount failures); never rewrite exit_code.'),
});
export type StepResult = z.infer<typeof StepResult>;

export const runStep = {
  input: z
    .object({
      mode: z
        .enum(['chroot', 'live'])
        .describe('chroot: run inside the mounted target root. live: run on the Hydra OS Live root (unused in V1).'),
      target_path: TargetPath.optional().describe('Mounted target root; required for chroot mode.'),
      timeout_s: z.number().int().min(1).max(600).default(120).describe('Payload timeout in seconds.'),
      step: StepDispatch,
    })
    .refine((i) => i.mode !== 'chroot' || i.target_path !== undefined, {
      message: 'chroot mode requires target_path',
      path: ['target_path'],
    }),
  output: StepResult,
} as const;

export const operations = { runStep } as const;
