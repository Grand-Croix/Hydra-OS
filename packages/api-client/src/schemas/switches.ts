import { SwitchPowerStatus } from '@repo/database/enums';
import { z } from 'zod';
import { BooleanQueryParamSchema, INT4_MAX } from './common';
import { DeviceCoreSchema, DeviceDescriptionUpdateSchema, DeviceListFiltersSchema } from './device-core';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';
import { zodEnumFromPrisma } from './prisma-enum';

export const SwitchPowerStatusSchema = zodEnumFromPrisma(SwitchPowerStatus);
export type { SwitchPowerStatus };

export const SWITCH_ROLES = ['leaf', 'spine', 'core', 'border', 'management', 'serial-console'] as const;
export const SWITCH_FABRICS = ['east-west', 'north-south', 'oob', 'management'] as const;

// The columns stay free text (NetBox has no enum for either), so reads pass legacy values through.
const SwitchRoleSchema = z.enum(SWITCH_ROLES);
const SwitchFabricSchema = z.enum(SWITCH_FABRICS);

export const SwitchSchema = z.object({
  deviceId: z.string().uuid().describe('Device UUID — the identifier for the Switch-role device.'),
  name: z.string().describe('Device hostname.'),
  nickname: z.string().nullable().describe('Operator-supplied display nickname.'),
  powerStatus: SwitchPowerStatusSchema.nullable().describe('Observed power state; null when never reported.'),
  switchRole: SwitchRoleSchema.or(z.string())
    .nullable()
    .describe('Switch role: leaf, spine, core, border, management or serial-console; legacy values pass through.'),
  fabric: SwitchFabricSchema.or(z.string())
    .nullable()
    .describe('Fabric the switch serves: east-west, north-south, oob or management; legacy values pass through.'),
  portCount: z.number().int().nullable().describe('Physical port count on the chassis.'),
  ...DeviceCoreSchema.shape,
  deletedAt: z.coerce
    .date()
    .nullable()
    .describe('Decommissioning marker — non-null means the switch has been decommissioned (soft-deleted).'),
  createdAt: z.coerce.date().describe('Creation timestamp.'),
  updatedAt: z.coerce.date().describe('Last update timestamp.'),
});
export type Switch = z.infer<typeof SwitchSchema>;

export const UpdateSwitchRequestSchema = z.object({
  nickname: z.string().trim().min(1).nullable().optional().describe('Operator-supplied display nickname.'),
  description: DeviceDescriptionUpdateSchema,
  switchRole: SwitchRoleSchema.nullable().optional().describe('Switch role; null clears it.'),
  fabric: SwitchFabricSchema.nullable().optional().describe('Fabric the switch serves; null clears it.'),
  portCount: z
    .number()
    .int()
    .min(0)
    .max(INT4_MAX)
    .nullable()
    .optional()
    .describe('Physical port count on the chassis.'),
  powerStatus: SwitchPowerStatusSchema.nullable().optional().describe('Observed power state.'),
});
export type UpdateSwitchRequest = z.infer<typeof UpdateSwitchRequestSchema>;

export const SwitchesQuerySchema = PaginationQuerySchema.merge(DeviceListFiltersSchema).extend({
  switchRole: z.string().trim().min(1).optional().describe('Filter by switch role'),
  fabric: z.string().trim().min(1).optional().describe('Filter by fabric'),
  decommissioned: BooleanQueryParamSchema.optional().describe(
    'When true, list decommissioned (soft-deleted) switches instead.',
  ),
});
export type SwitchesQuery = z.infer<typeof SwitchesQuerySchema>;

export const SwitchListResponseSchema = createPaginatedResponseSchema(SwitchSchema);
export type SwitchListResponse = z.infer<typeof SwitchListResponseSchema>;
