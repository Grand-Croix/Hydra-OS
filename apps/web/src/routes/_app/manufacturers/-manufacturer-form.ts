import { SLUG_MESSAGE, SLUG_PATTERN } from '@repo/api-client';
import { z } from 'zod';

export const manufacturerFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  // A blank slug means "auto-generate from the name"; anything else must be kebab-case,
  // so the edit form says so inline instead of the request coming back as a 400.
  slug: z
    .string()
    .trim()
    .refine((value) => value === '' || SLUG_PATTERN.test(value), { message: SLUG_MESSAGE }),
  description: z.string(),
});

export type ManufacturerFormData = z.infer<typeof manufacturerFormSchema>;
