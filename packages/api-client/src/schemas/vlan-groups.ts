import { z } from 'zod';
import { VLAN_VID_MAX, VLAN_VID_MIN } from './ipam';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './pagination';
import { ZoneSummarySchema } from './summaries';

export const VlanGroupSchema = z.object({
  id: z.string().uuid().describe('VLAN group UUID'),
  name: z.string().describe('VLAN group name'),
  description: z.string().nullable().describe('VLAN group description'),
  minVid: z.number().int().describe('Minimum VLAN ID in this group'),
  maxVid: z.number().int().describe('Maximum VLAN ID in this group'),
  zoneId: z.string().uuid().nullable().describe('Associated zone UUID'),
  zone: ZoneSummarySchema.nullable().describe('Zone the group is scoped to, or null for a global group'),
  vlanCount: z.number().int().describe("Number of the caller's active VLANs in this group"),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type VlanGroup = z.infer<typeof VlanGroupSchema>;

export const VlanGroupNameSchema = z
  .string()
  .trim()
  .min(1, 'VLAN group name is required')
  .max(100, 'VLAN group name must be at most 100 characters');

export const CreateVlanGroupRequestSchema = z.object({
  name: VlanGroupNameSchema.describe('VLAN group name, 1–100 characters once surrounding whitespace is trimmed'),
  description: z.string().trim().nullable().optional().describe('VLAN group description'),
  minVid: z.number().int().min(VLAN_VID_MIN).max(VLAN_VID_MAX).optional().describe('Minimum VLAN ID in this group'),
  maxVid: z.number().int().min(VLAN_VID_MIN).max(VLAN_VID_MAX).optional().describe('Maximum VLAN ID in this group'),
  zoneId: z.string().uuid().nullable().optional().describe('Associated zone UUID'),
});
export type CreateVlanGroupRequest = z.infer<typeof CreateVlanGroupRequestSchema>;

export const UpdateVlanGroupRequestSchema = z.object({
  name: VlanGroupNameSchema.optional().describe(
    'VLAN group name, 1–100 characters once surrounding whitespace is trimmed',
  ),
  description: z.string().trim().nullable().optional().describe('VLAN group description'),
  minVid: z.number().int().min(VLAN_VID_MIN).max(VLAN_VID_MAX).optional().describe('Minimum VLAN ID in this group'),
  maxVid: z.number().int().min(VLAN_VID_MIN).max(VLAN_VID_MAX).optional().describe('Maximum VLAN ID in this group'),
  zoneId: z.string().uuid().optional().describe('Move the group to another zone of the caller'),
});
export type UpdateVlanGroupRequest = z.infer<typeof UpdateVlanGroupRequestSchema>;

export const VlanGroupListQuerySchema = PaginationQuerySchema.extend({
  search: PaginationQuerySchema.shape.search.describe('Search by VLAN group name or description'),
  zoneId: z.string().uuid().optional().describe('Filter by zone UUID'),
});
export type VlanGroupListQuery = z.infer<typeof VlanGroupListQuerySchema>;
export const VlanGroupListResponseSchema = createPaginatedResponseSchema(VlanGroupSchema);
