import { z } from 'zod';
import { BooleanQueryParamSchema, INT4_MAX } from './common';
import { DeviceCoreSchema, DeviceDescriptionUpdateSchema, DeviceListFiltersSchema } from './device-core';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';

export const PatchPanelSchema = z.object({
  deviceId: z.string().uuid().describe('Device UUID — the identifier for the PatchPanel-role device.'),
  name: z.string().describe('Device hostname.'),
  nickname: z.string().nullable().describe('Operator-supplied display nickname.'),
  panelType: z.string().nullable().describe('Panel medium, such as fiber or copper.'),
  portCount: z.number().int().nullable().describe('Front-port positions the panel provides.'),
  rackUnitHeight: z.number().int().nullable().describe('Height of the panel in rack units (U).'),
  ...DeviceCoreSchema.shape,
  deletedAt: z.coerce
    .date()
    .nullable()
    .describe('Decommissioning marker — non-null means the patch panel has been decommissioned (soft-deleted).'),
  createdAt: z.coerce.date().describe('Creation timestamp.'),
  updatedAt: z.coerce.date().describe('Last update timestamp.'),
});
export type PatchPanel = z.infer<typeof PatchPanelSchema>;

export const UpdatePatchPanelRequestSchema = z.object({
  nickname: z.string().trim().min(1).nullable().optional().describe('Operator-supplied display nickname.'),
  description: DeviceDescriptionUpdateSchema,
  panelType: z.string().trim().min(1).nullable().optional().describe('Panel medium, such as fiber or copper.'),
  portCount: z
    .number()
    .int()
    .nonnegative()
    .max(INT4_MAX)
    .nullable()
    .optional()
    .describe('Front-port positions the panel provides.'),
  rackUnitHeight: z
    .number()
    .int()
    .nonnegative()
    .max(INT4_MAX)
    .nullable()
    .optional()
    .describe('Height of the panel in rack units (U).'),
});
export type UpdatePatchPanelRequest = z.infer<typeof UpdatePatchPanelRequestSchema>;

export const PatchPanelsQuerySchema = PaginationQuerySchema.merge(DeviceListFiltersSchema).extend({
  decommissioned: BooleanQueryParamSchema.optional().describe(
    'When true, list decommissioned (soft-deleted) patch panels instead.',
  ),
});
export type PatchPanelsQuery = z.infer<typeof PatchPanelsQuerySchema>;

export const PatchPanelListResponseSchema = createPaginatedResponseSchema(PatchPanelSchema);
export type PatchPanelListResponse = z.infer<typeof PatchPanelListResponseSchema>;
