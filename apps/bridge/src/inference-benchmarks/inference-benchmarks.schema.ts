import { z } from 'zod';

export const inferenceBenchmarksSagaPayloadSchema = z
  .object({
    device_id: z.string(),
    suites: z.array(z.string().min(1)).min(1),
    test_run_ids: z.record(z.string(), z.string()),
    image_prefix: z.string().min(1),
    runner_tag: z.string().min(1),
  })
  .strict();

export type InferenceBenchmarksSagaPayload = z.infer<typeof inferenceBenchmarksSagaPayloadSchema>;
