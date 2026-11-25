import { z } from 'zod';

import { DeviceCoreSchema, DeviceCoreUpdateSchema, DeviceListFiltersSchema } from './device-core';
import { InterfaceSchema } from './interface';
import { PaginationQuerySchema } from './pagination';

export const ZoneControllerTypeEnum = z
  .enum(['managed', 'self-hosted'])
  .describe('Deployment model of the zone controller');
export type ZoneControllerType = z.infer<typeof ZoneControllerTypeEnum>;

export const ZoneControllerResponseSchema = z.object({
  id: z.string().describe('Brokkr Device UUID of the zone controller'),
  name: z.string().describe('Display name of the zone controller'),
  nickname: z.string().nullable().describe('Operator-supplied display nickname'),
  status: z.string().describe('Current operational status of the zone controller'),
  type: ZoneControllerTypeEnum.describe('Deployment model of the zone controller'),
  datacenter: z
    .object({
      id: z.string().describe('Brokkr Zone UUID of the datacenter'),
      name: z.string().describe('Name of the datacenter'),
    })
    .describe('Datacenter the zone controller is located in'),
  interfaces: z.array(InterfaceSchema).describe('Network interfaces attached to the zone controller'),
  ...DeviceCoreSchema.omit({ status: true }).shape,
  online: z
    .boolean()
    .describe('Whether the zone controller is reporting live right now (recent Redis heartbeat); derived at read time'),
  is_leader: z.boolean().describe('Whether this zone controller currently holds zone leadership'),
  created_at: z.string().describe('When the zone controller device record was created (ISO-8601)'),
  updated_at: z.string().describe('When the zone controller device record was last updated (ISO-8601)'),
  active_plugins: z
    .array(
      z.object({
        id: z.string().describe('Stable plugin identifier from the plugin manifest'),
        version: z.string().describe('Version of the plugin active on the zone controller'),
      }),
    )
    .describe(
      'Plugins active on this zone controller, self-reported via the live presence heartbeat; empty when offline',
    ),
});

export type ZoneControllerResponse = z.infer<typeof ZoneControllerResponseSchema>;

export const ZoneControllersQuerySchema = PaginationQuerySchema.merge(DeviceListFiltersSchema);
export type ZoneControllersQuery = z.infer<typeof ZoneControllersQuerySchema>;

// A zone controller's name and zone are fixed: its presence and VRRP bindings key on its hostname, its queue on the zone UUID.
export const UpdateZoneControllerRequestSchema = DeviceCoreUpdateSchema.omit({ name: true, zoneId: true });
export type UpdateZoneControllerRequest = z.infer<typeof UpdateZoneControllerRequestSchema>;

/** @deprecated Use `ZoneControllerTypeEnum`. */
export const BridgeTypeEnum = ZoneControllerTypeEnum;
/** @deprecated Use `ZoneControllerType`. */
export type BridgeType = ZoneControllerType;
/** @deprecated Use `ZoneControllerResponseSchema`. */
export const BridgeResponseSchema = ZoneControllerResponseSchema;
/** @deprecated Use `ZoneControllerResponse`. */
export type BridgeResponse = ZoneControllerResponse;
/** @deprecated Use `ZoneControllersQuerySchema`. */
export const BridgesQuerySchema = ZoneControllersQuerySchema;
/** @deprecated Use `ZoneControllersQuery`. */
export type BridgesQuery = ZoneControllersQuery;
