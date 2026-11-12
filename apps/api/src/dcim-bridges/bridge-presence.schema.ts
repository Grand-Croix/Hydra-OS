import { z } from 'zod';

export const BridgePresenceInterfaceSchema = z.object({
  iface: z.string(),
  mac: z.string(),
  subnet: z.string(),
  ip: z.string(),
  gateway: z.string().optional(),
  routed: z.boolean().optional(),
});

export const BridgePresencePluginSchema = z.object({
  id: z.string(),
  version: z.string(),
});
