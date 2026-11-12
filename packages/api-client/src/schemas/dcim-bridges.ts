import { z } from 'zod';

import { DeviceCoreSchema, DeviceListFiltersSchema } from './device-core';
import { InterfaceSchema } from './interface';
import { PaginationQuerySchema } from './pagination';

export const BridgeTypeEnum = z.enum(['managed', 'self-hosted']).describe('Deployment model of the bridge');
export type BridgeType = z.infer<typeof BridgeTypeEnum>;

export const BridgeResponseSchema = z.object({
  id: z.string().describe('Brokkr Device UUID of the bridge'),
  name: z.string().describe('Display name of the bridge'),
  status: z.string().describe('Current operational status of the bridge'),
  type: BridgeTypeEnum.describe('Deployment model of the bridge'),
  datacenter: z
    .object({
      id: z.string().describe('Brokkr Zone UUID of the datacenter'),
      name: z.string().describe('Name of the datacenter'),
    })
    .describe('Datacenter the bridge is located in'),
  interfaces: z.array(InterfaceSchema).describe('Network interfaces attached to the bridge'),
  ...DeviceCoreSchema.omit({ status: true }).shape,
  online: z
    .boolean()
    .describe('Whether the bridge is reporting live right now (recent Redis heartbeat); derived at read time'),
  is_leader: z.boolean().describe('Whether this bridge currently holds zone leadership'),
  created_at: z.string().describe('When the bridge device record was created (ISO-8601)'),
  updated_at: z.string().describe('When the bridge device record was last updated (ISO-8601)'),
  active_plugins: z
    .array(
      z.object({
        id: z.string().describe('Stable plugin identifier from the plugin manifest'),
        version: z.string().describe('Version of the plugin active on the bridge'),
      }),
    )
    .describe(
      'Bridge plugins active on this instance, self-reported via the live presence heartbeat; empty when offline',
    ),
});

export type BridgeResponse = z.infer<typeof BridgeResponseSchema>;

export const BridgesQuerySchema = PaginationQuerySchema.merge(DeviceListFiltersSchema);
export type BridgesQuery = z.infer<typeof BridgesQuerySchema>;
