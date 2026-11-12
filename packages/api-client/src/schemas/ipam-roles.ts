import { z } from 'zod';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './pagination';

export const IpamPrefixVlanRoleSchema = z.object({
  id: z.string().uuid().describe('IPAM prefix/VLAN role UUID'),
  name: z.string().describe('Role name'),
  slug: z.string().describe('Role slug'),
  weight: z.number().int().describe('Role weight for ordering'),
  description: z.string().nullable().describe('Role description'),
  prefixCount: z.number().int().describe('Live prefixes visible to the caller that carry this role'),
  ipRangeCount: z.number().int().describe('Live IP ranges visible to the caller that carry this role'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type IpamPrefixVlanRole = z.infer<typeof IpamPrefixVlanRoleSchema>;

export const IpamRoleNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(100, 'Name must be at most 100 characters');
export const IpamRoleSlugSchema = z
  .string()
  .trim()
  .min(1, 'Slug is required')
  .max(100, 'Slug must be at most 100 characters');

export const CreateIpamPrefixVlanRoleRequestSchema = z.object({
  name: IpamRoleNameSchema.describe('Role name, 1–100 characters once trimmed'),
  slug: IpamRoleSlugSchema.describe('Role slug, 1–100 characters once trimmed'),
  weight: z.number().int().optional().default(1000).describe('Role weight for ordering'),
  description: z.string().trim().optional().describe('Role description'),
});
export type CreateIpamPrefixVlanRoleRequest = z.infer<typeof CreateIpamPrefixVlanRoleRequestSchema>;

export const UpdateIpamPrefixVlanRoleRequestSchema = z.object({
  name: IpamRoleNameSchema.optional().describe('Role name, 1–100 characters once trimmed'),
  slug: IpamRoleSlugSchema.optional().describe('Role slug, 1–100 characters once trimmed'),
  weight: z.number().int().optional().describe('Role weight for ordering'),
  description: z.string().trim().nullable().optional().describe('Role description'),
});
export type UpdateIpamPrefixVlanRoleRequest = z.infer<typeof UpdateIpamPrefixVlanRoleRequestSchema>;

export const IpamPrefixVlanRoleListQuerySchema = PaginationQuerySchema.extend({
  search: PaginationQuerySchema.shape.search.describe('Search by role name, slug or description'),
});
export type IpamPrefixVlanRoleListQuery = z.infer<typeof IpamPrefixVlanRoleListQuerySchema>;
export const IpamPrefixVlanRoleListResponseSchema = createPaginatedResponseSchema(IpamPrefixVlanRoleSchema);
