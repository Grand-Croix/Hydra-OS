import { z } from 'zod';

export const peerGroupFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be at most 100 characters'),
  description: z.string(),
});

export type PeerGroupFormData = z.infer<typeof peerGroupFormSchema>;

export function toPeerGroupBody(data: PeerGroupFormData) {
  return { name: data.name, description: data.description || null };
}
