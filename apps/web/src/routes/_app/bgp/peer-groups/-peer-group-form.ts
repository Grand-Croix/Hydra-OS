import { z } from 'zod';

export const peerGroupFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  description: z.string(),
});

export type PeerGroupFormData = z.infer<typeof peerGroupFormSchema>;

export function toPeerGroupBody(data: PeerGroupFormData) {
  return { name: data.name, description: data.description || null };
}
