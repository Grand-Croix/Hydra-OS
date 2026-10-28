import { z } from 'zod';

export const prefixListFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  description: z.string(),
  family: z.enum(['ipv4', 'ipv6', '']),
});

export type PrefixListFormData = z.infer<typeof prefixListFormSchema>;

export function toPrefixListBody(data: PrefixListFormData) {
  return { name: data.name, description: data.description || null, family: data.family || null };
}
