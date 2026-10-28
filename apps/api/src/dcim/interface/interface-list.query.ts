import type { DcimInterfaceListQuery } from '@repo/api-client';
import { CableTerminationType, InterfaceType, Prisma, TagObjectType } from '@repo/database';
import type { PortTable } from '../connected-endpoint/port-page.query';

/** The interface types NetBox's `kind=virtual` covers; drives the kind filter, the default order and the record rules. */
export const VIRTUAL_INTERFACE_TYPES: readonly InterfaceType[] = [InterfaceType.VIRTUAL, InterfaceType.BOND];

const isVirtual = Prisma.sql`COALESCE(p."type"::text IN (${Prisma.join(VIRTUAL_INTERFACE_TYPES)}), false)`;

/** Bonds and virtual interfaces lead the default order, the way an operator reads a device's ports. */
export const VIRTUAL_FIRST = [Prisma.sql`${isVirtual} DESC`];

export const INTERFACE_TABLE: PortTable = {
  table: 'Interface',
  terminationType: CableTerminationType.INTERFACE,
  tagObjectType: TagObjectType.INTERFACE,
  softDeleted: true,
  markConnected: true,
  defaultLeadingSort: VIRTUAL_FIRST,
};

type InterfaceOnlyFilters = Partial<Pick<DcimInterfaceListQuery, 'kind' | 'hasIp' | 'fabric' | 'switchRole'>>;

/** Interface filters beyond the shared port ones; `p` is the interface, `d` its device. */
export function interfaceListConditions(filters: InterfaceOnlyFilters): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [];
  if (filters.kind) conditions.push(filters.kind === 'virtual' ? isVirtual : Prisma.sql`NOT ${isVirtual}`);
  if (filters.hasIp !== undefined) {
    const hasIp = Prisma.sql`EXISTS (
      SELECT 1 FROM "IpAddress" ip WHERE ip."interfaceId" = p."id" AND ip."deletedAt" IS NULL
    )`;
    conditions.push(filters.hasIp ? hasIp : Prisma.sql`NOT ${hasIp}`);
  }
  if (filters.fabric) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "Switch" s WHERE s."deviceId" = d."id" AND s."fabric" = ${filters.fabric})`,
    );
  }
  if (filters.switchRole) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "Switch" s WHERE s."deviceId" = d."id" AND s."switchRole" = ${filters.switchRole})`,
    );
  }
  return conditions;
}
