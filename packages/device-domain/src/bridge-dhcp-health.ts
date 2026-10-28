import type { ZoneBridgeDhcpHealth } from '@repo/api-client';
import { z } from 'zod';

// the projection the bridge status service publishes; field names are the bridge's wire contract
const BridgeDhcpStandbyHealthSchema = z.object({
  is_leader: z.boolean(),
  hydrated: z.boolean(),
  answering: z.boolean(),
  pxe_port_bound: z.boolean(),
});

// a field the bridge wrote but the reader cannot parse reads as no report, the same as a bridge that never wrote it
export function parseStandbyHealth(raw: string | undefined): ZoneBridgeDhcpHealth['dhcp'] {
  if (raw === undefined) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = BridgeDhcpStandbyHealthSchema.safeParse(json);
  if (!parsed.success) return null;
  return {
    isLeader: parsed.data.is_leader,
    hydrated: parsed.data.hydrated,
    answering: parsed.data.answering,
    pxePortBound: parsed.data.pxe_port_bound,
  };
}
