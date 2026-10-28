import { z } from 'zod';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './pagination';
import { OrganizationSummarySchema } from './summaries';

export const AsnSchema = z.object({
  id: z.string().uuid().describe('ASN record UUID'),
  asn: z.number().int().describe('Autonomous System Number'),
  description: z.string().nullable().describe('ASN description'),
  asdot: z
    .string()
    .nullable()
    .describe('Asdot notation (high.low) for a 4-byte ASN, e.g. 64086.60910; null for a 2-byte ASN'),
  organizationId: z.string().uuid().nullable().describe('Owning organization UUID'),
  organization: OrganizationSummarySchema.nullable().describe('Owning organization'),
  sessionCount: z
    .number()
    .int()
    .nonnegative()
    .describe('BGP sessions that use this ASN on the local or the remote side'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type Asn = z.infer<typeof AsnSchema>;

export const ASN_MIN = 1;
export const ASN_MAX = 4294967295;
export const ASN_RANGE_MESSAGE = `ASN must be between ${ASN_MIN} and ${ASN_MAX}`;

export const OptionalAsnInputSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === '' || (/^\d+$/.test(value) && Number(value) >= ASN_MIN && Number(value) <= ASN_MAX),
    ASN_RANGE_MESSAGE,
  )
  .describe('Optional ASN form input: empty, or a whole number within ASN_MIN..ASN_MAX');

export const CreateAsnRequestSchema = z.object({
  asn: z
    .number()
    .int()
    .min(ASN_MIN, ASN_RANGE_MESSAGE)
    .max(ASN_MAX, ASN_RANGE_MESSAGE)
    .describe(`Autonomous System Number (${ASN_MIN}-${ASN_MAX}, RFC 6793)`),
  description: z.string().trim().nullable().optional().describe('ASN description'),
});
export type CreateAsnRequest = z.infer<typeof CreateAsnRequestSchema>;

export const UpdateAsnRequestSchema = z.object({
  asn: z
    .number()
    .int()
    .min(ASN_MIN, ASN_RANGE_MESSAGE)
    .max(ASN_MAX, ASN_RANGE_MESSAGE)
    .optional()
    .describe(`Autonomous System Number (${ASN_MIN}-${ASN_MAX}, RFC 6793)`),
  description: z.string().trim().nullable().optional().describe('ASN description'),
});
export type UpdateAsnRequest = z.infer<typeof UpdateAsnRequestSchema>;

export const AsnListQuerySchema = PaginationQuerySchema.extend({
  search: PaginationQuerySchema.shape.search.describe('Search by exact AS number or description text'),
});
export type AsnListQuery = z.infer<typeof AsnListQuerySchema>;
export const AsnListResponseSchema = createPaginatedResponseSchema(AsnSchema);
