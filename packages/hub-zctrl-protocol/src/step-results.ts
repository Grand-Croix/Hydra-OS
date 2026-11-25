import { z } from 'zod';

export const teeConfigStepResultSchema = z.object({
  action: z.enum(['enabled', 'disabled']).optional(),
  success: z.boolean().optional(),
  skipped: z.boolean().optional(),
  reason: z.string().optional(),
});

export type TeeConfigStepResult = z.infer<typeof teeConfigStepResultSchema>;
