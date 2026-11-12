import { CreateSshKeyRequestSchema } from '@repo/api-client';
import { parseSshPublicKey } from '@repo/utils';
import { z } from 'zod';

export const sshKeyFormSchema = z.object({
  name: CreateSshKeyRequestSchema.shape.name,
  key: CreateSshKeyRequestSchema.shape.key.min(1, 'SSH key is required').superRefine((key, ctx) => {
    const parsed = parseSshPublicKey(key);
    if ('problem' in parsed) ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.problem });
  }),
});

export type SshKeyFormData = z.infer<typeof sshKeyFormSchema>;
