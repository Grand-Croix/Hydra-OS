import { RackFace } from '@repo/database/enums';
import { z } from 'zod';
import { zodEnumFromPrisma } from './prisma-enum';
import { DeviceRoleSchema, DeviceRoleSummarySchema } from './summaries';

export const RackElevationUnitSchema = z.object({
  unit: z.number().describe('Rack unit number'),
  face: zodEnumFromPrisma(RackFace).describe('Rack face'),
  occupied: z.boolean().describe('Whether this unit is occupied'),
  device: z
    .object({
      id: z.string().uuid().describe('Device UUID'),
      name: z.string().describe('Device name'),
      role: DeviceRoleSchema.nullable().describe('Device role, picks the role-specific detail page'),
      heightU: z.number().int().describe('Device height in rack units'),
      position: z.number().describe('Device position in rack'),
    })
    .nullable()
    .describe('Device occupying this unit, if any'),
});
export type RackElevationUnit = z.infer<typeof RackElevationUnitSchema>;

export const RackZeroUDeviceSchema = DeviceRoleSummarySchema.extend({
  face: zodEnumFromPrisma(RackFace).describe('Rack face the device is recorded on'),
});

export const RackElevationSchema = z.object({
  units: z.array(RackElevationUnitSchema).describe('One row per rack unit and face, lowest unit first'),
  zeroU: z
    .array(RackZeroUDeviceSchema)
    .describe('Devices racked here without a position (0U devices such as vertical PDUs), by name'),
});
export type RackElevation = z.infer<typeof RackElevationSchema>;

export const RackElevationQuerySchema = z.object({
  face: zodEnumFromPrisma(RackFace).optional().describe('Filter by rack face'),
});
export type RackElevationQuery = z.infer<typeof RackElevationQuerySchema>;
