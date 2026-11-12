import type { DcimInterfaceListQuery } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { holds, INTERFACE_HAS_IP, interfaceKindCondition, interfacePillConditions } from '@repo/device-domain';
import type { FilterPill } from '@repo/utils';

type InterfaceOnlyFilters = Partial<Pick<DcimInterfaceListQuery, 'kind' | 'hasIp' | 'fabric' | 'switchRole'>>;

/** Interface filters beyond the shared port ones; `p` is the interface, `s` its device's switch row. */
export function interfaceListConditions(filters: InterfaceOnlyFilters, pills: FilterPill[]): Prisma.Sql[] {
  const conditions = interfacePillConditions(pills);
  const kind = filters.kind && interfaceKindCondition(filters.kind);
  if (kind) conditions.push(kind);
  if (filters.hasIp !== undefined) conditions.push(holds(filters.hasIp, INTERFACE_HAS_IP));
  if (filters.fabric) conditions.push(Prisma.sql`s."fabric" = ${filters.fabric}`);
  if (filters.switchRole) conditions.push(Prisma.sql`s."switchRole" = ${filters.switchRole}`);
  return conditions;
}
