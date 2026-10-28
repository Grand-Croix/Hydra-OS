import { z } from 'zod';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './pagination';

import { IpAddressSummarySchema, PrefixSummarySchema, VrfSummarySchema } from './summaries';

export const GatewaySchema = z.object({
  id: z.string().uuid().describe('Gateway UUID'),
  routingPriority: z.number().int().nullable().describe('Gateway routing priority'),
  vrfId: z.string().uuid().nullable().describe('Associated VRF UUID'),
  gatewayIpId: z.string().uuid().describe('Gateway IP address UUID'),
  prefixId: z.string().uuid().describe('Associated prefix UUID'),
  gatewayIp: IpAddressSummarySchema.describe('Summary of the IP address acting as the gateway'),
  prefix: PrefixSummarySchema.describe('Summary of the prefix this gateway serves'),
  vrf: VrfSummarySchema.nullable().describe('Summary of the associated VRF, or null for the global routing table'),
  createdAt: z.coerce.date().describe('Creation timestamp'),
  updatedAt: z.coerce.date().describe('Last update timestamp'),
});
export type Gateway = z.infer<typeof GatewaySchema>;

export const CreateGatewayRequestSchema = z.object({
  gatewayIpId: z.string().uuid().describe('Gateway IP address UUID'),
  prefixId: z.string().uuid().describe('Associated prefix UUID'),
  vrfId: z.string().uuid().nullable().optional().describe('Associated VRF UUID'),
  routingPriority: z.number().int().optional().describe('Gateway routing priority'),
});
export type CreateGatewayRequest = z.infer<typeof CreateGatewayRequestSchema>;

export const UpdateGatewayRequestSchema = z.object({
  gatewayIpId: z.string().uuid().optional().describe('Gateway IP address UUID'),
  prefixId: z.string().uuid().optional().describe('Associated prefix UUID'),
  vrfId: z.string().uuid().nullable().optional().describe('Associated VRF UUID'),
  routingPriority: z.number().int().nullable().optional().describe('Gateway routing priority'),
});
export type UpdateGatewayRequest = z.infer<typeof UpdateGatewayRequestSchema>;

export const GatewayListQuerySchema = PaginationQuerySchema.extend({
  vrfId: z.string().uuid().optional().describe('Filter by VRF UUID'),
  prefixId: z.string().uuid().optional().describe('Filter by prefix UUID'),
});
export type GatewayListQuery = z.infer<typeof GatewayListQuerySchema>;
export const GatewayListResponseSchema = createPaginatedResponseSchema(GatewaySchema);
