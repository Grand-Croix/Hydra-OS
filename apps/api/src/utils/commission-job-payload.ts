import { IpxeBuildTarget } from '@repo/database';
import { z } from 'zod';

// Job.job of a Commission job; the boot options carry the operator's choices until the qualify claim copies them onto the Server row
export const CommissionJobPayloadSchema = z.object({
  zoneId: z.string(),
  bmcMacAddress: z.string(),
  bmcIp: z.string().nullable(),
  liveLayerId: z.string().nullable().optional(),
  ipxeBuildTarget: z.nativeEnum(IpxeBuildTarget).nullable().optional(),
  purgeTtys: z.boolean().nullable().optional(),
});
export type CommissionJobPayload = z.infer<typeof CommissionJobPayloadSchema>;

export function buildCommissionJobPayload(input: {
  zoneId: string;
  bmcMac: string;
  bmcIp: string | null;
  liveLayerId: string | null;
  ipxeBuildTarget: IpxeBuildTarget | null;
  purgeTtys: boolean | null;
}): CommissionJobPayload {
  return {
    zoneId: input.zoneId,
    bmcMacAddress: input.bmcMac,
    bmcIp: input.bmcIp,
    liveLayerId: input.liveLayerId,
    ipxeBuildTarget: input.ipxeBuildTarget,
    purgeTtys: input.purgeTtys,
  };
}

const BootOptionsSchema = CommissionJobPayloadSchema.pick({
  liveLayerId: true,
  ipxeBuildTarget: true,
  purgeTtys: true,
});

// a legacy supplier commission stores a JSON string, which carries no choice
export function commissionBootOptions(payload: unknown): {
  liveLayerId: string | null;
  ipxeBuildTarget: IpxeBuildTarget | null;
  purgeTtys: boolean | null;
} {
  const parsed = BootOptionsSchema.safeParse(payload);
  return {
    liveLayerId: parsed.success ? (parsed.data.liveLayerId ?? null) : null,
    ipxeBuildTarget: parsed.success ? (parsed.data.ipxeBuildTarget ?? null) : null,
    purgeTtys: parsed.success ? (parsed.data.purgeTtys ?? null) : null,
  };
}

// unset choices leave the Server column alone
export function serverBootOptionsPatch(boot: {
  liveLayerId?: string | null;
  ipxeBuildTarget?: IpxeBuildTarget | null;
  purgeTtys?: boolean | null;
}): { liveLayerId?: string; ipxeBuildTarget?: IpxeBuildTarget; purgeTtys?: boolean } {
  return {
    ...(boot.liveLayerId != null ? { liveLayerId: boot.liveLayerId } : {}),
    ...(boot.ipxeBuildTarget != null ? { ipxeBuildTarget: boot.ipxeBuildTarget } : {}),
    ...(boot.purgeTtys != null ? { purgeTtys: boot.purgeTtys } : {}),
  };
}

export function commissionLiveLayerId(payload: unknown): string | null {
  return commissionBootOptions(payload).liveLayerId;
}
