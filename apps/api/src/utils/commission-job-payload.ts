import { z } from 'zod';

// Job.job of a Commission job; liveLayerId carries the operator's live OS until the qualify claim copies it onto the Server row
export const CommissionJobPayloadSchema = z.object({
  zoneId: z.string(),
  bmcMacAddress: z.string(),
  bmcIp: z.string().nullable(),
  liveLayerId: z.string().nullable().optional(),
});
export type CommissionJobPayload = z.infer<typeof CommissionJobPayloadSchema>;

export function buildCommissionJobPayload(input: {
  zoneId: string;
  bmcMac: string;
  bmcIp: string | null;
  liveLayerId: string | null;
}): CommissionJobPayload {
  return { zoneId: input.zoneId, bmcMacAddress: input.bmcMac, bmcIp: input.bmcIp, liveLayerId: input.liveLayerId };
}

const LiveLayerIdSchema = z.object({ liveLayerId: z.string().nullable().optional() });

// a legacy supplier commission stores a JSON string, which carries no choice
export function commissionLiveLayerId(payload: unknown): string | null {
  const parsed = LiveLayerIdSchema.safeParse(payload);
  return parsed.success ? (parsed.data.liveLayerId ?? null) : null;
}
