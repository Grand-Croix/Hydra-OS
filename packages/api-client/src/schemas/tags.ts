import { TagObjectType } from '@repo/database/enums';
import { z } from 'zod';
import { PaginationQuerySchema, createPaginatedResponseSchema } from './pagination';
import { zodEnumFromPrisma } from './prisma-enum';
import { DeviceRoleSummarySchema, TagSummarySchema, ZoneSummarySchema } from './summaries';

export const TagObjectTypeSchema = zodEnumFromPrisma(TagObjectType).describe('Kind of object a tag is assigned to');
export type TagObjectTypeValue = z.infer<typeof TagObjectTypeSchema>;

/** Permission an actor needs to tag or untag an object of each kind; the API gates writes on it, the web hides the editor. */
export const TAGGABLE_PERMISSIONS: Record<TagObjectTypeValue, { resource: string; action: string }> = {
  DEVICE: { resource: 'device', action: 'update' },
  INTERFACE: { resource: 'dcim', action: 'update' },
  PREFIX: { resource: 'ipam', action: 'update' },
  VLAN: { resource: 'ipam', action: 'update' },
  VRF: { resource: 'ipam', action: 'update' },
  IP_ADDRESS: { resource: 'ipam', action: 'update' },
  ZONE: { resource: 'zone', action: 'update' },
  // No cluster:* permission exists; clusters are SDN network groups, so the network resource gates them.
  CLUSTER: { resource: 'network', action: 'update' },
  CONSOLE_PORT: { resource: 'dcim', action: 'update' },
  CONSOLE_SERVER_PORT: { resource: 'dcim', action: 'update' },
  POWER_PORT: { resource: 'dcim', action: 'update' },
  POWER_OUTLET: { resource: 'dcim', action: 'update' },
  FRONT_PORT: { resource: 'dcim', action: 'update' },
  REAR_PORT: { resource: 'dcim', action: 'update' },
  IP_RANGE: { resource: 'ipam', action: 'update' },
  CABLE: { resource: 'dcim', action: 'update' },
  RACK: { resource: 'dcim', action: 'update' },
  CIRCUIT: { resource: 'network', action: 'update' },
};

export const TagSchema = z.object({
  id: z.string().uuid().describe('Tag UUID'),
  name: z.string().describe('Tag name'),
  slug: z.string().nullable().describe('URL-safe slug derived from name'),
  color: z.string().nullable().describe('Tag display color (hex or named)'),
  description: z.string().nullable().describe('Tag description'),
  organizationId: z.string().uuid().nullable().describe('Owning organization UUID; null for global/system tags'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type Tag = z.infer<typeof TagSchema>;

export const TagCountsSchema = z.object({
  total: z.number().int().describe('Number of objects carrying this tag across every object type'),
  // Zod v3 infers a full record for z.record(enum, ...) although it never requires every key.
  byObjectType: z
    .record(TagObjectTypeSchema, z.number().int())
    .transform((counts): Partial<Record<TagObjectTypeValue, number>> => counts)
    .describe('Number of tagged objects per object type; absent keys mean zero'),
});
export type TagCounts = z.infer<typeof TagCountsSchema>;

export const TagWithCountsSchema = TagSchema.extend({
  counts: TagCountsSchema.describe('Assignment counts, so filters can read "Cabling Red (38,785)"'),
});
export type TagWithCounts = z.infer<typeof TagWithCountsSchema>;

export const CreateTagRequestSchema = z.object({
  name: z.string().min(1).describe('Tag name'),
  color: z.string().nullable().optional().describe('Tag display color (hex or named)'),
  description: z.string().trim().nullable().optional().describe('Tag description'),
});
export type CreateTagRequest = z.infer<typeof CreateTagRequestSchema>;

export const UpdateTagRequestSchema = z.object({
  name: z.string().min(1).optional().describe('Tag name'),
  color: z.string().nullable().optional().describe('Tag display color (hex or named)'),
  description: z.string().trim().nullable().optional().describe('Tag description'),
});
export type UpdateTagRequest = z.infer<typeof UpdateTagRequestSchema>;

export const TagListQuerySchema = PaginationQuerySchema.pick({
  page: true,
  pageSize: true,
  sort: true,
  search: true,
  filters: true,
}).extend({
  objectType: TagObjectTypeSchema.optional().describe(
    'Only tags assigned to at least one object of this type, e.g. INTERFACE for the interfaces list filter',
  ),
});
export type TagListQuery = z.infer<typeof TagListQuerySchema>;

export const TagListResponseSchema = createPaginatedResponseSchema(TagWithCountsSchema);
export type TagListResponse = z.infer<typeof TagListResponseSchema>;

export const TagAssignmentInputSchema = z.object({
  objectType: TagObjectTypeSchema,
  objectId: z.string().uuid().describe('UUID of the object to tag or untag'),
});
export type TagAssignmentInput = z.infer<typeof TagAssignmentInputSchema>;

export const TagAssignmentSchema = TagAssignmentInputSchema.extend({
  tagId: z.string().uuid().describe('Tag UUID'),
});
export type TagAssignment = z.infer<typeof TagAssignmentSchema>;

export const TaggedDeviceSchema = DeviceRoleSummarySchema;
export type TaggedDevice = z.infer<typeof TaggedDeviceSchema>;

export const TaggedObjectSchema = TagAssignmentInputSchema.extend({
  name: z.string().describe('Display name of the tagged object: device or interface name, prefix, IP address'),
  device: TaggedDeviceSchema.nullable()
    .default(null)
    .describe('Device context: the device itself for DEVICE rows, the parent device for INTERFACE rows, else null'),
  zone: ZoneSummarySchema.nullable()
    .default(null)
    .describe('Zone of the tagged object when it carries one (device, prefix, cluster)'),
});
export type TaggedObject = z.infer<typeof TaggedObjectSchema>;

export const ObjectTagSchema = TagSummarySchema.extend({
  organizationId: z.string().uuid().nullable().describe('Owning organization UUID; null for a global tag'),
});
export type ObjectTag = z.infer<typeof ObjectTagSchema>;

export const TagFilterOptionsQuerySchema = z.object({
  objectType: TagObjectTypeSchema.describe('Object type the list filters, e.g. INTERFACE for the interfaces list'),
});

export const TagFilterOptionSchema = ObjectTagSchema.extend({
  count: z.number().int().describe('Number of visible objects of the requested type carrying this tag'),
});
export type TagFilterOption = z.infer<typeof TagFilterOptionSchema>;

export const TagFilterOptionsResponseSchema = z
  .array(TagFilterOptionSchema)
  .describe('Every tag used on at least one visible object of the type, ordered by name');
export type TagFilterOptionsResponse = z.infer<typeof TagFilterOptionsResponseSchema>;

export const ObjectTagsResponseSchema = z.object({
  assigned: z.array(ObjectTagSchema).describe('Tags currently on the object, ordered by name'),
  available: z
    .array(ObjectTagSchema)
    .describe("Tags the caller may assign: the object organization's tags plus global tags, ordered by name"),
});
export type ObjectTagsResponse = z.infer<typeof ObjectTagsResponseSchema>;

export const ReplaceObjectTagsRequestSchema = z.object({
  tagIds: z.array(z.string().uuid()).max(100).describe('Full replacement set of tag UUIDs for the object'),
});
export type ReplaceObjectTagsRequest = z.infer<typeof ReplaceObjectTagsRequestSchema>;

export const TagAssignmentListQuerySchema = PaginationQuerySchema.pick({ page: true, pageSize: true }).extend({
  objectType: TagObjectTypeSchema.optional().describe('Only assignments on this object type'),
});
export type TagAssignmentListQuery = z.infer<typeof TagAssignmentListQuerySchema>;

export const TagAssignmentListResponseSchema = createPaginatedResponseSchema(TaggedObjectSchema);
export type TagAssignmentListResponse = z.infer<typeof TagAssignmentListResponseSchema>;

// Accepts `?tagId=a` and `?tagId=a&tagId=b`; a list narrows to objects carrying every tag (NetBox semantics).
export const TagIdFilterSchema = z
  .union([z.string().uuid(), z.array(z.string().uuid()).max(20)])
  .transform((value) => (Array.isArray(value) ? value : [value]))
  .optional()
  .describe('Tag UUID(s); repeat the parameter to require every listed tag');
