import { z } from 'zod';
import { ConnectionCableSchema, DcimCableEndSchema, DcimCableListQuerySchema, dcimFeedSideField } from './dcim';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './pagination';

export const connectionRowFields = {
  id: z.string().uuid().describe('UUID of the cable that makes this connection'),
  cable: ConnectionCableSchema.describe('Cable that makes this connection'),
};

const end = (description: string) =>
  DcimCableEndSchema.nullable().describe(`${description}, or null when its port no longer exists`);

export const InterfaceConnectionSchema = z.object({
  ...connectionRowFields,
  interfaceA: end('Interface on the A side of the cable'),
  interfaceB: end('Interface on the B side of the cable'),
});
export type InterfaceConnection = z.infer<typeof InterfaceConnectionSchema>;

export const ConsoleConnectionSchema = z.object({
  ...connectionRowFields,
  consolePort: end('Console port of the managed device'),
  consoleServerPort: end('Console server port the console port is cabled to'),
});
export type ConsoleConnection = z.infer<typeof ConsoleConnectionSchema>;

export const PowerConnectionSchema = z.object({
  ...connectionRowFields,
  powerPort: end('Power port of the powered device'),
  powerOutlet: end('PDU outlet the power port is cabled to'),
  feedSide: dcimFeedSideField,
});
export type PowerConnection = z.infer<typeof PowerConnectionSchema>;

export const ConnectionListQuerySchema = PaginationQuerySchema.extend(
  DcimCableListQuerySchema.pick({ zoneId: true, rackId: true, deviceId: true }).shape,
);
export type ConnectionListQuery = z.infer<typeof ConnectionListQuerySchema>;

export const InterfaceConnectionListResponseSchema = createPaginatedResponseSchema(InterfaceConnectionSchema);
export type InterfaceConnectionListResponse = z.infer<typeof InterfaceConnectionListResponseSchema>;

export const ConsoleConnectionListResponseSchema = createPaginatedResponseSchema(ConsoleConnectionSchema);
export type ConsoleConnectionListResponse = z.infer<typeof ConsoleConnectionListResponseSchema>;

export const PowerConnectionListResponseSchema = createPaginatedResponseSchema(PowerConnectionSchema);
export type PowerConnectionListResponse = z.infer<typeof PowerConnectionListResponseSchema>;
