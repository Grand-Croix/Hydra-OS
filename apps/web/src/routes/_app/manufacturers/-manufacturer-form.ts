import { z } from 'zod';

export const manufacturerFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  slug: z.string(),
  description: z.string(),
});

export type ManufacturerFormData = z.infer<typeof manufacturerFormSchema>;
