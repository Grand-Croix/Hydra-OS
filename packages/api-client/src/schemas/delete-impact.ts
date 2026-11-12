import { CABLE_PORT_SLUGS, DELETE_IMPACT_RECORD_TYPES } from '@repo/utils';
import { z } from 'zod';
import { BooleanQueryParamSchema } from './common';

export const ForceDeleteQuerySchema = z.object({
  force: BooleanQueryParamSchema.optional().describe(
    'Remove everything the record holds or is attached to instead of refusing the delete. The caller needs delete ' +
      'permission on every record type that is removed; the whole cascade commits or rolls back as one transaction.',
  ),
});
export type ForceDeleteQuery = z.infer<typeof ForceDeleteQuerySchema>;

export const DeleteImpactItemSchema = z.object({
  recordType: z.enum(DELETE_IMPACT_RECORD_TYPES).describe('Kind of record a forced delete would also remove.'),
  count: z.number().int().positive().describe('How many records of this kind a forced delete would remove.'),
  permission: z
    .string()
    .describe('Permission (`resource:action`) the caller needs to remove records of this kind, e.g. dcim:delete.'),
});

export const DeleteImpactSchema = z.object({
  permission: z.string().describe('Permission (`resource:action`) needed to delete the record itself.'),
  removes: z.array(DeleteImpactItemSchema).describe('Records a forced delete would also remove, one entry per kind.'),
  refusal: z
    .string()
    .nullable()
    .describe(
      'Why a forced delete would be refused because it would reach records another organization owns; null when it can go ahead.',
    ),
});
export type DeleteImpact = z.infer<typeof DeleteImpactSchema>;

const { CIRCUIT_TERMINATION: _circuitTermination, ...DELETABLE_PORT_SLUGS } = CABLE_PORT_SLUGS;

export const DcimPortDeleteImpactPathParamsSchema = z.object({
  portType: z
    .nativeEnum(DELETABLE_PORT_SLUGS)
    .describe('Port kind as a URL slug, e.g. interface, console-port, rear-port.'),
  portId: z.string().uuid().describe('UUID of the port whose delete is previewed.'),
});
