import type { ZoneControllerDhcpHealth } from '@repo/api-client';
import { z } from 'zod';

// the projection the zone controller status service publishes; field names are the zone controller's wire contract
const ZctrlDhcpStandbyHealthSchema = z.object({
  is_leader: z.boolean(),
  hydrated: z.boolean(),
  answering: z.boolean(),
  pxe_port_bound: z.boolean(),
});

// a field the zone controller wrote but the reader cannot parse reads as no report, the same as one that never wrote it
export function parseStandbyHealth(raw: string | undefined): ZoneControllerDhcpHealth['dhcp'] {
  if (raw === undefined) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = ZctrlDhcpStandbyHealthSchema.safeParse(json);
  if (!parsed.success) return null;
  return {
    isLeader: parsed.data.is_leader,
    hydrated: parsed.data.hydrated,
    answering: parsed.data.answering,
    pxePortBound: parsed.data.pxe_port_bound,
  };
}
