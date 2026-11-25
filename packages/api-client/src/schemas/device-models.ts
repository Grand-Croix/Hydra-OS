import { z } from 'zod';
import { AirflowSchema } from './cdus';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';
import { DeviceRoleCountSchema, ManufacturerSummarySchema } from './summaries';

export const DeviceModelSchema = z.object({
  id: z.string().uuid().describe('Device model UUID'),
  manufacturer: ManufacturerSummarySchema.describe('Manufacturer that makes this model'),
  model: z.string().describe('Hardware model name'),
  slug: z.string().nullable().describe('URL-safe identifier derived from manufacturer and model'),
  formFactor: z.string().nullable().describe('Physical form factor (e.g. 1U, 2U, blade)'),
  description: z.string().nullable().describe('Device model description'),
  isFullDepth: z.boolean().describe('Whether the device occupies the full depth of a rack'),
  heightU: z.number().int().nullable().describe('Height in rack units'),
  maxPowerW: z.number().int().nullable().describe('Maximum power draw in watts'),
  airflow: AirflowSchema.nullable().describe('Direction air moves through the chassis; null when unknown'),
  deviceCount: z.number().int().nonnegative().describe('Live devices of this model, across every role'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type DeviceModel = z.infer<typeof DeviceModelSchema>;

export const DeviceModelDetailSchema = DeviceModelSchema.extend({
  devicesByRole: z
    .array(DeviceRoleCountSchema)
    .describe('Live devices of this model counted per role, in role order; roles with no devices are omitted'),
});
export type DeviceModelDetail = z.infer<typeof DeviceModelDetailSchema>;

export const CreateDeviceModelRequestSchema = z.object({
  manufacturerId: z.string().uuid().describe('Manufacturer UUID'),
  model: z.string().trim().min(1).describe('Hardware model name'),
  formFactor: z.string().nullable().optional().describe('Physical form factor (e.g. 1U, 2U, blade)'),
  description: z.string().trim().nullable().optional().describe('Device model description'),
  isFullDepth: z.boolean().optional().describe('Whether the device occupies the full depth of a rack'),
  heightU: z.number().int().min(0).max(1000).nullable().optional().describe('Height in rack units'),
  maxPowerW: z.number().int().min(0).nullable().optional().describe('Maximum power draw in watts'),
  airflow: AirflowSchema.nullable().optional().describe('Direction air moves through the chassis; null clears it'),
});
export type CreateDeviceModelRequest = z.infer<typeof CreateDeviceModelRequestSchema>;

export const UpdateDeviceModelRequestSchema = CreateDeviceModelRequestSchema.partial();
export type UpdateDeviceModelRequest = z.infer<typeof UpdateDeviceModelRequestSchema>;

export const DeviceModelListQuerySchema = PaginationQuerySchema.extend({
  manufacturerId: z.string().uuid().optional().describe('Filter by manufacturer UUID'),
});
export type DeviceModelListQuery = z.infer<typeof DeviceModelListQuerySchema>;

export const DeviceModelListResponseSchema = createPaginatedResponseSchema(DeviceModelSchema);
export type DeviceModelListResponse = z.infer<typeof DeviceModelListResponseSchema>;
