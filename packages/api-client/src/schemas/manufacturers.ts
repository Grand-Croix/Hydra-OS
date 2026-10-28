import { z } from 'zod';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';

export const ManufacturerSchema = z.object({
  id: z.string().uuid().describe('Manufacturer UUID'),
  name: z.string().describe('Manufacturer name, e.g. Dell'),
  slug: z.string().nullable().describe('URL-safe slug derived from the name unless set explicitly'),
  description: z.string().nullable().describe('Manufacturer description'),
  deviceModelCount: z
    .number()
    .int()
    .nonnegative()
    .describe('Device models whose manufacturer name matches this manufacturer, case-insensitive'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type Manufacturer = z.infer<typeof ManufacturerSchema>;

export const CreateManufacturerRequestSchema = z.object({
  name: z.string().trim().min(1).describe('Manufacturer name'),
  slug: z.string().trim().nullable().optional().describe('URL-safe slug; derived from the name when omitted'),
  description: z.string().trim().nullable().optional().describe('Manufacturer description'),
});
export type CreateManufacturerRequest = z.infer<typeof CreateManufacturerRequestSchema>;

export const UpdateManufacturerRequestSchema = z.object({
  name: z.string().trim().min(1).optional().describe('Manufacturer name'),
  slug: z
    .string()
    .trim()
    .nullable()
    .optional()
    .describe('URL-safe slug; re-derived from a new name when omitted, null clears it'),
  description: z.string().trim().nullable().optional().describe('Manufacturer description'),
});
export type UpdateManufacturerRequest = z.infer<typeof UpdateManufacturerRequestSchema>;

export const ManufacturerListQuerySchema = PaginationQuerySchema;
export type ManufacturerListQuery = z.infer<typeof ManufacturerListQuerySchema>;

export const ManufacturerListResponseSchema = createPaginatedResponseSchema(ManufacturerSchema);
export type ManufacturerListResponse = z.infer<typeof ManufacturerListResponseSchema>;
