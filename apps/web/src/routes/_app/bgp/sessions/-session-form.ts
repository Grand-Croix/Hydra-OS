import { BgpSessionStatusSchema, type BgpSession } from '@repo/api-client';
import { z } from 'zod';

export const sessionFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  status: BgpSessionStatusSchema,
  description: z.string(),
  deviceId: z.string(),
  localAsnId: z.string(),
  remoteAsnId: z.string(),
  localAddressId: z.string(),
  remoteAddressId: z.string(),
  peerGroupId: z.string(),
  prefixListInId: z.string(),
  prefixListOutId: z.string(),
  circuitId: z.string(),
});

export type SessionFormData = z.infer<typeof sessionFormSchema>;

export function sessionFormValues(session?: BgpSession): SessionFormData {
  return {
    name: session?.name ?? '',
    status: session?.status ?? 'ACTIVE',
    description: session?.description ?? '',
    deviceId: session?.deviceId ?? '',
    localAsnId: session?.localAsnId ?? '',
    remoteAsnId: session?.remoteAsnId ?? '',
    localAddressId: session?.localAddressId ?? '',
    remoteAddressId: session?.remoteAddressId ?? '',
    peerGroupId: session?.peerGroupId ?? '',
    prefixListInId: session?.prefixListInId ?? '',
    prefixListOutId: session?.prefixListOutId ?? '',
    circuitId: session?.circuitId ?? '',
  };
}

export function toSessionBody(data: SessionFormData) {
  return {
    name: data.name,
    status: data.status,
    description: data.description || null,
    deviceId: data.deviceId || null,
    localAsnId: data.localAsnId || null,
    remoteAsnId: data.remoteAsnId || null,
    localAddressId: data.localAddressId || null,
    remoteAddressId: data.remoteAddressId || null,
    peerGroupId: data.peerGroupId || null,
    prefixListInId: data.prefixListInId || null,
    prefixListOutId: data.prefixListOutId || null,
    circuitId: data.circuitId || null,
  };
}
