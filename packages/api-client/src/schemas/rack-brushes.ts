import { z } from 'zod';
import { BooleanQueryParamSchema, INT4_MAX } from './common';
import { DeviceCoreSchema, DeviceDescriptionUpdateSchema, DeviceListFiltersSchema } from './device-core';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';

export const RackBrushSchema = z.object({
  deviceId: z.string().uuid().describe('Device UUID — the identifier for the RackBrush-role device.'),
  name: z.string().describe('Device hostname.'),
  nickname: z.string().nullable().describe('Operator-supplied display nickname.'),
  brushMaterial: z.string().nullable().describe('Brush bristle material, such as nylon or polypropylene.'),
  rackUnitHeight: z.number().int().nullable().describe('Height of the brush panel in rack units (U).'),
  ...DeviceCoreSchema.shape,
  deletedAt: z.coerce
    .date()
    .nullable()
    .describe('Decommissioning marker — non-null means the rack brush has been decommissioned (soft-deleted).'),
  createdAt: z.coerce.date().describe('Creation timestamp.'),
  updatedAt: z.coerce.date().describe('Last update timestamp.'),
});
export type RackBrush = z.infer<typeof RackBrushSchema>;

export const UpdateRackBrushRequestSchema = z.object({
  nickname: z.string().trim().min(1).nullable().optional().describe('Operator-supplied display nickname.'),
  description: DeviceDescriptionUpdateSchema,
  brushMaterial: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .optional()
    .describe('Brush bristle material, such as nylon or polypropylene.'),
  rackUnitHeight: z
    .number()
    .int()
    .nonnegative()
    .max(INT4_MAX)
    .nullable()
    .optional()
    .describe('Height of the brush panel in rack units (U).'),
});
export type UpdateRackBrushRequest = z.infer<typeof UpdateRackBrushRequestSchema>;

export const RackBrushesQuerySchema = PaginationQuerySchema.merge(DeviceListFiltersSchema).extend({
  decommissioned: BooleanQueryParamSchema.optional().describe(
    'When true, list decommissioned (soft-deleted) rack brushes instead.',
  ),
});
export type RackBrushesQuery = z.infer<typeof RackBrushesQuerySchema>;

export const RackBrushListResponseSchema = createPaginatedResponseSchema(RackBrushSchema);
export type RackBrushListResponse = z.infer<typeof RackBrushListResponseSchema>;
