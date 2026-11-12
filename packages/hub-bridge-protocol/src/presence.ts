import { z } from 'zod';

// a python-parity hash: booleans are the strings 'True'/'False' and registered_at is float seconds
export const BridgePresenceHashSchema = z.object({
  instance_id: z.string().min(1),
  is_leader: z.string().optional(),
  brokkr_worker_version: z.string().optional(),
  brokkr_live_version: z.string().optional(),
  registered_at: z.string().optional(),
  interfaces_json: z.string().optional(),
  active_plugins_json: z.string().optional(),
  // JSON of the bridge dhcp standby health projection; absent from a bridge that predates the field
  dhcp_standby_health: z.string().optional(),
});

export type BridgePresenceHash = z.infer<typeof BridgePresenceHashSchema>;

export type BridgePresenceHashInput = z.input<typeof BridgePresenceHashSchema>;
