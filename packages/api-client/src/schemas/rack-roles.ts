import { z } from 'zod';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';
import { SlugSchema } from './slug';

export const DcimRackRoleSchema = z.object({
  id: z.string().uuid().describe('Rack role UUID'),
  name: z.string().describe('Rack role name'),
  slug: z.string().describe('Rack role slug'),
  color: z.string().nullable().describe('Rack role display color; written as bare 6-digit hex'),
  description: z.string().nullable().describe('Rack role description'),
  rackCount: z.number().int().nonnegative().describe('Racks with this role visible to the caller'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type DcimRackRole = z.infer<typeof DcimRackRoleSchema>;

export const RackRoleNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(100, 'Name must be at most 100 characters');

export const RACK_ROLE_COLOR_MESSAGE = 'Color must be a 6-digit hex value, e.g. 3366ff or #3366ff';

// Stored bare (no '#'), matching the NetBox-sourced rows and the hub color picker.
export const RackRoleColorSchema = z
  .string()
  .trim()
  .regex(/^#?[0-9a-fA-F]{6}$/, RACK_ROLE_COLOR_MESSAGE)
  .transform((value) => value.replace(/^#/, '').toLowerCase());

// The record enforces SLUG_PATTERN only when the slug changes, so a legacy slug can be resent.
export const RackRoleUpdateSlugSchema = z.string().trim().min(1, 'Slug is required');

export const CreateDcimRackRoleRequestSchema = z.object({
  name: RackRoleNameSchema.describe('Rack role name, 1-100 characters once trimmed'),
  slug: SlugSchema.describe('Rack role slug'),
  color: RackRoleColorSchema.optional().describe(
    '6-digit hex color, with or without a leading #; stored bare lowercase',
  ),
  description: z.string().trim().optional().describe('Rack role description'),
});
export type CreateDcimRackRoleRequest = z.infer<typeof CreateDcimRackRoleRequestSchema>;

export const UpdateDcimRackRoleRequestSchema = z.object({
  name: RackRoleNameSchema.optional().describe('Rack role name, 1-100 characters once trimmed'),
  slug: RackRoleUpdateSlugSchema.optional().describe(
    'Rack role slug; a changed slug must be kebab-case, the stored one is accepted as is',
  ),
  color: RackRoleColorSchema.nullable()
    .optional()
    .describe('6-digit hex color, with or without a leading #; stored bare lowercase, null clears it'),
  description: z.string().trim().nullable().optional().describe('Rack role description'),
});
export type UpdateDcimRackRoleRequest = z.infer<typeof UpdateDcimRackRoleRequestSchema>;

export const DcimRackRoleListQuerySchema = PaginationQuerySchema;
export type DcimRackRoleListQuery = z.infer<typeof DcimRackRoleListQuerySchema>;
export const DcimRackRoleListResponseSchema = createPaginatedResponseSchema(DcimRackRoleSchema);
export type DcimRackRoleListResponse = z.infer<typeof DcimRackRoleListResponseSchema>;
