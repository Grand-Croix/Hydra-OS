import { DeviceStatus, RackFace } from '@repo/database/enums';
import { z } from 'zod';
import { BooleanQueryParamSchema } from './common';
import { DevicePrimaryIpsSchema } from './device-primary-ips';
import { zodEnumFromPrisma } from './prisma-enum';
import { OrganizationSummarySchema, RackNameSummarySchema, RegionSummarySchema, TagSummarySchema } from './summaries';
import { TagIdFilterSchema } from './tags';

export const DeviceStatusSchema = zodEnumFromPrisma(DeviceStatus).describe('Coarse device lifecycle status');

export const DeviceCoreZoneSchema = z
  .object({
    id: z.string().uuid().describe('Zone UUID'),
    name: z.string().describe('Zone display name'),
    region: RegionSummarySchema.nullable().describe('Region the zone belongs to; null when unset'),
  })
  .strict();

export const DeviceRackAssignmentSummarySchema = z
  .object({
    rack: RackNameSummarySchema.describe('Rack the device is assigned to'),
    position: z.number().nullable().describe('Lowest rack unit the device occupies; null for 0U devices'),
    face: zodEnumFromPrisma(RackFace).describe('Rack face the device is mounted on'),
    heightU: z.number().describe('Rack units the device occupies'),
  })
  .strict();

export const DeviceCoreModelSchema = z
  .object({
    id: z.string().uuid().describe('Device model UUID'),
    manufacturer: z.string().describe('Manufacturer name'),
    model: z.string().describe('Manufacturer model name'),
    heightU: z.number().nullable().describe('Model height in rack units; 0 or null for 0U equipment'),
  })
  .strict();

export const DeviceCountsSchema = z
  .object({
    interfaces: z.number().int().describe('Live interfaces on the device'),
    consolePorts: z.number().int().describe('Console ports on the device'),
    consoleServerPorts: z.number().int().describe('Console server ports on the device'),
    powerPorts: z.number().int().describe('Power ports (inlets) on the device'),
    powerOutlets: z.number().int().describe('Power outlets on the device'),
    frontPorts: z.number().int().describe('Front ports on the device'),
    rearPorts: z.number().int().describe('Rear ports on the device'),
    cables: z.number().int().describe('Cables with at least one termination on the device'),
  })
  .strict();
export type DeviceCounts = z.infer<typeof DeviceCountsSchema>;

// Every per-role read spreads this shape, so the shared device columns are presented in one place.
export const DeviceCoreSchema = z.object({
  status: DeviceStatusSchema,
  serial: z.string().nullable().describe('System serial number, falling back to the legacy serial column'),
  assetTag: z.string().nullable().describe('Operator-assigned asset tag'),
  description: z.string().nullable().describe('Free-text operator notes'),
  zone: DeviceCoreZoneSchema.nullable().describe('Zone the device sits in, with its region'),
  rackAssignment: DeviceRackAssignmentSummarySchema.nullable().describe('Rack placement; null when unracked'),
  deviceModel: DeviceCoreModelSchema.nullable().describe('Device model; null when unknown'),
  supplier: OrganizationSummarySchema.nullable().describe('Supplier organization that owns the device'),
  ...DevicePrimaryIpsSchema.shape,
  tags: z.array(TagSummarySchema).describe('Tags assigned to the device'),
  counts: DeviceCountsSchema.describe('Related object counts, used to hide empty tabs'),
});
export type DeviceCore = z.infer<typeof DeviceCoreSchema>;

export const DeviceListFiltersSchema = z.object({
  zoneId: z.string().uuid().optional().describe('Filter by zone UUID'),
  rackId: z.string().uuid().optional().describe('Filter by assigned rack UUID'),
  deviceModelId: z.string().uuid().optional().describe('Filter by device model UUID'),
  manufacturer: z.string().trim().min(1).optional().describe('Filter by device model manufacturer name'),
  status: DeviceStatusSchema.optional().describe('Filter by device lifecycle status'),
  tagId: TagIdFilterSchema,
  unracked: BooleanQueryParamSchema.optional().describe('true: only devices without a rack; false: only racked ones'),
});
export type DeviceListFilters = z.infer<typeof DeviceListFiltersSchema>;

export const DeviceDescriptionUpdateSchema = z
  .string()
  .trim()
  .max(4000)
  .transform((value) => value || null)
  .nullable()
  .optional()
  .describe('Free-text operator notes; empty clears them');
