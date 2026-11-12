import { DeviceRole } from '@repo/database';
import { z } from 'zod';

// Prisma `select` shapes matching the `*SummarySchema` contracts (packages/api-client/README.md).
export const nameSummarySelect = { id: true, name: true } as const;
/** Persistence-side row shape a `nameSummarySelect` produces; records nest it for FK summaries. */
export const NameSummaryRowSchema = z.object({ id: z.string(), name: z.string() });

export const rackSummarySelect = { id: true, name: true, zone: { select: nameSummarySelect } } as const;

export const ipAddressSummarySelect = { id: true, address: true } as const;
export const IpAddressSummaryRowSchema = z.object({ id: z.string(), address: z.string() });

export const asnSummarySelect = { id: true, asn: true } as const;
export const AsnSummaryRowSchema = z.object({ id: z.string(), asn: z.coerce.number() });

export const circuitSummarySelect = { id: true, cid: true } as const;
export const CircuitSummaryRowSchema = z.object({ id: z.string(), cid: z.string() });

export const deviceRoleSummarySelect = { id: true, name: true, role: true } as const;
/** `include` for a device-owned row (ports) whose presenter shows the parent device chip. */
export const deviceRoleSummaryInclude = { device: { select: deviceRoleSummarySelect } } as const;
export const DeviceRoleSummaryRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.nativeEnum(DeviceRole).nullable(),
});

type Row<T extends z.ZodTypeAny> = z.infer<T> | null;

// The api tsconfig relaxes strictNullChecks, so zod infers every nested field as optional; presenters
// project rows through these to hand the contract its required fields.
export function nameSummary(row: Row<typeof NameSummaryRowSchema>) {
  return row && { id: row.id, name: row.name };
}

export function ipAddressSummary(row: Row<typeof IpAddressSummaryRowSchema>) {
  return row && { id: row.id, address: row.address };
}

export function asnSummary(row: Row<typeof AsnSummaryRowSchema>) {
  return row && { id: row.id, asn: row.asn };
}

export function circuitSummary(row: Row<typeof CircuitSummaryRowSchema>) {
  return row && { id: row.id, cid: row.cid };
}

export const RackSummaryRowSchema = NameSummaryRowSchema.extend({ zone: NameSummaryRowSchema });

export function rackSummary(row: z.infer<typeof RackSummaryRowSchema>) {
  return { id: row.id, name: row.name, zone: { id: row.zone.id, name: row.zone.name } };
}

export function deviceRoleSummary(row: Row<typeof DeviceRoleSummaryRowSchema>) {
  return row && { id: row.id, name: row.name, role: row.role };
}
