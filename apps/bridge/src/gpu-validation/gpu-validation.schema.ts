import {
  GPUVAL_SELECTION_REGEX,
  GpuvalProfile,
  ScratchDiskId as ScratchDiskIdSchema,
} from '@repo/bridge-agent-protocol';
import { z } from 'zod';

// Re-export the type so consumers (prepare-scratch.step.ts, gpu-validation.service.ts)
// keep their existing import paths.
export type ScratchDiskId = z.infer<typeof ScratchDiskIdSchema>;

export const gpuValidationSagaPayloadSchema = z
  .object({
    device_id: z.string(),
    test_run_id: z.string().min(1),
    profile: GpuvalProfile,
    tests: z.array(z.string().regex(GPUVAL_SELECTION_REGEX)).min(1).optional(),
    expect_gpus: z.number().int().positive().optional(),
    image_prefix: z.string().min(1),
    runner_tag: z.string().min(1),
    scratch_allowlist: z.array(ScratchDiskIdSchema),
  })
  .strict();

export type GpuValidationSagaPayload = z.infer<typeof gpuValidationSagaPayloadSchema>;
